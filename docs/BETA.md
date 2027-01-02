# The plan to a beta

> Written 2026-09-27. The facts come from five Opus readers over PLAN.md,
> FIX.md, COMPARISON.md, PACKAGING.md, STACK.md, SIDECAR.md,
> WHERE-THINGS-ARE.md, SHEETS.md, EVAL.md, eval/findings.md and the code
> (186 items), a writer and a critic; each claim was checked against the code
> at the time. The days are estimates. Mark each step DONE here as it lands,
> with the commit, the way PLAN.md's steps carry their "Built" notes.
>
> **2026-10-05: the beta now follows `CLIPS.md`.** The user's decision
> ("will finish this and will get back to the beta"): CLIPS.md's plan runs
> first, then R1–R12, R13 and R14 here (`CLIPS.md` §2, §16.27). Two edits
> the same day (`CLIPS.md` §16.25): R2 gained items 7–9 and R4's full route
> is `CLIPS.md` Step P; both are built inside that plan, before the beta
> resumes.
>
> **2026-11-14: part of `CLIPS.md` now comes after the beta.** The user's
> decisions (`CLIPS.md` §16.74, §16.75): the hand spike and phase 4
> (`CLIPS.md` §6.17, §6.18: "for now we will drop that") and step 5,
> B-roll (§8: "how about we move the b-roll after beta too"), with step
> 6's retrieved-fact cards (§9; the session's reading, not the user's
> words). So "CLIPS.md's plan runs first" means its part before the beta:
> phase 2's exit, phase 3, step 4, 1g, step 6's three 3D templates (built
> 2026-11-25, below) and step 7 (its creator style built 2026-11-25,
> below; `CLIPS.md` §2's 2026-11-14 note: 81.75–85.25 days with Step P,
> was 100.25–103.75), then R1–R12, R13 and R14 here; the moved parts
> (18.5 days, 24.5 with phase 4) come after. On 2026-11-15 the user also
> put captions as items on the timeline after the beta (`CLIPS.md`
> §16.76; §3 below).
>
> **2026-11-18: the deadline, 25 December 2026** (the user's), and three
> items before the beta, agreed the same day with an order (`CLIPS.md`
> §16.86, §2's 2026-11-18 note): `CLIPS.md` §6.16's phase 3 whole first,
> then the timeline's scroll, a choice of speech model, and Remove and
> folders on the uploads (§2 below, "Three items before the beta"; not
> R steps and not steps of `CLIPS.md`). Traditional keyframing comes
> after the beta by the session's recommendation, which the user did not
> object to and has not confirmed (§3 below). **2026-11-20: phase 3 is
> built** (`31e83b2..2236a00`, green on both runners at `2236a00`); its
> exit readings are left, all the user's: the development app on the Mac
> and everything on the Surface (`CLIPS.md` §6.12's "Phase 3's state,
> 2026-11-20"; phase 2's exit is still open too). **The three items are
> done on the build side, 2026-11-20**, pushed through `49c836e`. So what
> is left of `CLIPS.md` before the beta: phase 2's and phase 3's exit
> readings, step 4, 1g, step 6's three 3D templates (built 2026-11-25,
> below) and step 7 (its creator style built 2026-11-25, below), then
> R1–R12, R13 and R14 here.
>
> **2026-11-25: step 4, Best clips, is built** (`CLIPS.md` §7, built
> 2026-11-23 to 25 in five pieces, `e354cd8..d6000ed`, pushed once on
> 2026-11-25; CI green on `windows-latest` at `d6000ed`, the `macos-15`
> job cancelled unstarted for want of a runner, so not read; the
> session's suite, harness check and census green on the Mac). It is done
> on the build side only: its exit (`CLIPS.md` §7.8: the ten links rated,
> Clip it from a card on the Surface without swapping, YouTube's ASR
> timing against Whisper; whether the windows property meets its words,
> `CLIPS.md` §16.90) is open and the user's, no real model or link has
> gone through it, and nothing of it was read in the development app or
> on the Surface; its decisions are `CLIPS.md` §16.89-97. (Later on
> 2026-11-25: a real model answered and two real links were fetched and
> one exact range of each downloaded, outside Analyse and a card, on the session's
> picks, not the ten: `CLIPS.md` §7.7's note "Read on a real model,
> 2026-11-25"; §16.98, the model server's port, answered.) On 2026-11-23
> the user said, after a pull on the Surface and trying the speech models,
> "everything landed as expected" (no figures; it closes no exit by
> itself). So what is left of `CLIPS.md` before the beta, in `CLIPS.md`
> §2's order (2026-11-14, standing): 1g, Florence-2's caption placement
> (gated, free to slip behind M3), step 6's three 3D templates (built
> later that day, below), step 7's creator style (built later that day,
> below) and saved template, then R1–R12, R13 and R14 here; the
> session's list of 2026-11-25 puts 1g last, which the user has not
> decided (`CLIPS.md` §16.96). Beside them, the user's exit readings for
> phase 2, phase 3 and step 4. The deadline is unchanged, 25 December
> 2026; a feature freeze about 10 December is the session's suggestion,
> not confirmed by the user. The R list and its estimates are unchanged.
>
> **Later on 2026-11-25: the paste fix, and step 6's three 3D templates
> built.** The paste fix, `7553972` (the session's, at the user's ask):
> while a text box has the keyboard, the Edit menu's Cut, Copy, Paste,
> Delete and Select All act on the box, and a right-click in a text box
> gives Cut, Copy, Paste and Select All; the user tried it in the
> development app on the Mac: "perfect everything is good landed well" (no
> figure; not read on the Surface). The user's "lets continue the next"
> the session read as its recommended order (`CLIPS.md` §16.96, not
> answered in terms), and step 6's three 3D templates (`timeline`,
> `before-after`, `versus`; `CLIPS.md` §9) were built in three pieces,
> `8786882..03937b4`, and pushed once (the paste fix had been pushed alone
> earlier that day, its own CI run 45672761395); CI green on both runners
> at `03937b4` (run 45712905904), the first macOS job to complete since
> `e70c9e9`, so step 4 and the paste fix passed macOS CI inside it. They
> are done on the build side only: §9's exit is read on the Mac's harness
> page and in CI only, not met; its readings in the development app and on
> the Surface, the Hindi and Telugu fixtures, a real model's answers and
> the look are the user's, and the decisions are `CLIPS.md` §16.99-105.
> Step 6's retrieved-fact cards stay after the beta. So what is left of
> `CLIPS.md` before the beta, by the session's list of 2026-11-25 (the
> user has not contradicted it): step 7's creator style (built later that
> day, below), then its saved template (gated on `MARKET.md` Stage 0),
> then 1g, Florence-2's caption placement (gated, last; `CLIPS.md` §16.96
> open), then R1–R12, R13 and R14 here. Beside them, the user's exit
> readings for phase 2, phase 3, step 4 and step 6's 3D half. The deadline
> is unchanged, 25 December 2026; a feature freeze about 10 December is
> the session's suggestion, not confirmed by the user. Captions on the
> timeline come after the beta, and traditional keyframing too (the
> session's recommendation, above). The R list and its estimates are
> unchanged.
>
> **2026-11-25, late: step 7's creator style, "My look", is built**
> (`CLIPS.md` §10's two Built notes; the status block at its top), on the
> user's "lets continue now", in two pieces, `5ce2cb3..8730ff7`, pushed
> once with the 3D lane's docs record as `03937b4..6e8fcb9`; CI green on
> both runners at `6e8fcb9` (run 45729819708); the session's suite green
> on the Mac (391 files, 6470 tests passed at `8730ff7`); its look check
> (14 of 14) and census (1058 checked, missing []) on the harness page,
> with the harness's in-memory file and settings. It is done on the build
> side only: the Electron half (the real Save and Open dialogs, a real
> `.forgelook` file written and read, the real settings file) never ran
> and is covered by node tests with fakes; nothing was read in the
> development app or on the Surface; the user has not tried it (export a
> look named "Bride 5:30pm" on the Mac and on the Surface and import it
> back), and its decisions are `CLIPS.md` §16.106-111. The user will
> answer §16.99-105 after trying this build, by their word that evening.
> Step 7's other half, the saved template with slots, is not built:
> `CLIPS.md` §10 and §16.28's answer of 2026-10-05 have it wait for
> `MARKET.md` Stage 0, the user's answer to `CLIPS.md` §16.86 (2026-11-18)
> keeps it before the beta, the session's list has it next; which holds is
> the user's (`CLIPS.md` §16.111). So what is left of `CLIPS.md` before
> the beta, by the session's list of 2026-11-25 (the user has not
> contradicted it): the saved template (its gate `CLIPS.md` §16.111), then
> 1g, Florence-2's caption placement (gated, last; `CLIPS.md` §16.96
> open), then R1–R12, R13 and R14 here. Beside them, the user's exit
> readings for phase 2, phase 3, step 4 and step 6's 3D half, and their
> try of the creator style. The deadline is unchanged, 25 December 2026; a
> feature freeze about 10 December is the session's suggestion, not
> confirmed by the user. The R list and its estimates are unchanged.
>
> **2026-11-27: the clip maker section before the R list, and Florence-2
> after the beta.** After try-out 3 (on the Mac: the three new graphics
> landed; a look saved in "My look", its export and import not tried, and
> nothing tried on Windows), the user sent two sketches of the URL section
> and the window (`SHEETS.md` sheets 30 and 31) and agreed a clip maker
> section of five lanes (`CLIPS.md` §10a): the layout; source and count;
> captions; music and transitions; save as my recipe, which is step 7's
> saved template as the user defined it on 2026-11-25 (`CLIPS.md`
> §16.111). About 10 days by the session's estimate (3, 1.5, 2, 1.5, 2).
> **Lane 1, the layout, is built on the build side** (2026-11-27, ten
> commits `9c40848..3d19ea0`, pushed once; CI green on both runners at
> `3d19ea0`, run 46086275446; the session's suite, overlap check, census
> and other checks green on the Mac, the checks on the harness page): the
> user has not seen it, nothing of it was read in the development app or
> on the Surface, and its decisions are `CLIPS.md` §16.112-119. Lanes 2 to
> 5 are not started; each starts on the user's word. (2026-11-29: lane 2
> built 2026-11-28/29, below; lanes 3 to 5 not started.) (2026-12-01:
> lanes 3 and 4 built; lane 5 held until after the beta, the user's
> decision, `CLIPS.md` §16.111; below.) **Florence-2's
> caption placement (1g) moves to after the beta: the user's decision of
> 2026-11-27**, on the session's recommendation ("i agree with you and will
> move the folerance 2 after beta"; `CLIPS.md` §16.96). This supersedes the
> lists above that keep 1g or the saved template before the R list as
> their own items: what is left of `CLIPS.md` before the beta is the clip
> maker section's lanes 2 to 5 (about 7 days by the session's estimate:
> 1.5 + 2 + 1.5 + 2), then R1–R12, R13 and R14 here; the parts after the
> beta are now 21.5 days, 27.5 with phase 4 (`CLIPS.md` §2, was 18.5 and
> 24.5 above). (2026-12-01: lanes 2 to 4 built and lane 5 held until after
> the beta, so none of the lanes is left before it, and the parts after it
> are 24 days, 30 with phase 4; the block of that date below.) Beside them, the
> user's exit readings for phase 2, phase 3, step 4 and step 6's 3D half,
> their try of "My look"'s export and import, and their look at lane 1.
> **The sum, as it stands**: the lanes' 7 days and R1–R12's 11.5 to 13.5
> (§1 below) are 18.5 to 20.5 working days to the installer, before R13
> and R14 and before whatever the exit readings and R12's smoke test find;
> from Monday 30 November to Friday 25 December there are 20 weekdays. At
> the low end that leaves 1.5 of them; at the high end it is half a day
> over; R13 and R14 (4.5 to 7.5 days) do not fit before 25 December
> either way. The deadline
> is unchanged, 25 December 2026; a feature freeze about 10 December is
> the session's suggestion, not confirmed by the user. The R list and its
> estimates are unchanged.
>
> **Later the same evening (2026-11-27):** on the user's answers, a
> follow-up to lane 1 was built and pushed, `8c7aff5` (Best clips as one
> row of choices ending in Analyse, every chosen choice lit, a selected
> graphic keeping its footage clip's words; CI green on both runners, run
> 46092300031; `CLIPS.md` §10a; §16.112 and §16.114 answered, §16.113's
> bitrate half answered and its names half open, §16.115-119 open with
> §16.118's new (10) to (12), and §16.120 new and open). The MP3 320 / 128 bitrate
> choice goes after the beta, the user's word ("not required will do it
> later after beta"; §3 below). The user has not seen the layout or the
> follow-up. Next, as before: the user's look, then lane 2 on their word,
> lane 2 now beginning with the speech-model transcription (`CLIPS.md`
> §16.120). (Built 2026-11-28/29, below.)
>
> **2026-11-28/29: lane 2, source and count, built and pushed.** On the
> user's go of 2026-11-28 ("now lets next peice of this cource and count"),
> after they had tried the layout on both machines with a model on and
> reported no fault (not an exit reading), lane 2 was built on 28 and 29
> November: How many (1 to 4, or Custom to 10) and Size (16:9, 9:16, 1:1,
> in place of Make it vertical) in Best clips' row; Choose, for the user's
> own video as the URL tile's source; Transcribe with Whisper, for that
> video and for any link, a link's sound downloaded on the press and
> removed after (`CLIPS.md` §10a, §16.120). Eight commits, pushed once as
> `e104ef4..8e66756`; **CI green on both runners at `8e66756`** (run
> 46275434173: job 141385511253 `windows-latest` and job 141385511443
> `macos-15` success, the installer job skipped; read through
> api.github.com, the runners' own totals not known). The session's suite
> and checks were green on the Mac, the checks read on the harness page;
> nothing was read in the development app or on the Surface, no real link, download,
> AI helper run or speech model went through it, and **the user has not
> seen it**. Its design is the session's and not answered; its choices
> are `CLIPS.md` §16.120-128. The user's try of it is `CLIPS.md` §10a's
> lane 2 list (ten tries, the Mac first, then the Surface; tries, not
> exits). Lanes 3 to 5 are not started; each starts on the user's word.
> (2026-12-01: lanes 3 and 4 built, `CLIPS.md` §10a; lane 5 held until
> after the beta, `CLIPS.md` §16.111; below.)
> **The day sum, the session's arithmetic**: the block of 2026-11-27 above
> has lanes 2 to 5 at about 7 days (1.5 + 2 + 1.5 + 2) and R1–R12 at 11.5
> to 13.5, 18.5 to 20.5 working days against the 20 weekdays from Monday
> 30 November to Friday 25 December. Lane 2 (the 1.5) was built on
> Saturday 28 and Sunday 29 November, before that count starts. What is
> left of the lanes is 3 to 5: 2 + 1.5 + 2 = 5.5 days. So the sum is now
> 17 to 19 working days against the same 20 weekdays: 3 to spare at the
> low end, 1 at the high end, before whatever the user's try of lane 2
> finds, the exit readings and R12's smoke test; R13 and R14 (4.5 to 7.5
> days) still do not fit before 25 December. The R list and every
> estimate in it are unchanged, and so are the lanes' own estimates. The
> deadline is unchanged, 25 December 2026; a feature freeze about 10
> December is the session's suggestion, not confirmed by the user.
>
> **2026-11-29 to 2026-12-01: lanes 3 and 4 and the model-ask fix built
> and pushed; lane 5 held until after the beta.** Lane 3, captions
> (`CLIPS.md` §10a): Smart 2 and Smart 3, caption looks in turn made from
> the project's style; a Looks row in OUTPUT; a Captions chip in Best
> clips' row with Custom. Built 2026-11-29 on the user's go after trying
> lane 2 on both machines ("hey i tried on both devices, they landed
> nothing thats bothered me this time, we can go on to the 3pice
> captions?"; not an exit), twelve commits pushed as `880f9f9..992e684`;
> **CI green on both runners at `992e684`** (run 46309720426). The
> model-ask fix (`CLIPS.md` §10a, "The model ask"): no reasoning asked on
> the OpenAI shape, a cut-off answer retried with more room, "ran out of
> room" said; built 2026-11-30 after the user's report from the Surface,
> pushed as `992e684..2b663d9`; **CI green on both runners at `2b663d9`**
> (run 46403344693); not run against a real model by the session; the
> user's word from the Surface afterwards: "the before run was landed
> too". Lane 4, music and transitions: the Music and Transitions chips,
> Clip it's Music and Transitions steps, captions never doubled where two
> clips overlap, and sync; built 2026-11-30 on the user's go and four
> answers, seven commits pushed as `2b663d9..42fd5a4`; CI at `42fd5a4`
> (run 46477643676): `windows-latest` green, the `macos-15` job cancelled
> by GitHub before it started, for want of a runner, so **lane 4 has no
> macOS CI reading** (a re-run, the user's click, or the next code push).
> (2026-12-03: lane 4's code has a green macOS CI run at `330d5f0`, the
> next code push, run 46782960830, `macos-15` job 143125586154; the block
> of 2026-12-01, evening, below.)
> The session's suite and checks were green on the Mac, the checks read
> on the harness page; nothing was read in the development app or on the
> Surface by the session. The user's tries, their words only: lane 3 on
> the Mac, "worked well awesome"; lane 4 on both machines, "music was
> perfectly audible". The choices the lanes left are `CLIPS.md`
> §16.129-139 (§16.120-128 still open); what the user is asked to try is
> `CLIPS.md` §10a's lane 4 list and lane 3's "Not read for real", with
> Smart 2 / Smart 3 by eye in Telugu and Hindi. **Lane 5, save as my
> recipe (step 7's saved template), is held until after the beta: the
> user's decision of 2026-12-01**, after the session's read-only map and
> design ("it is very clumsy now bc its only for the clips im thinking of
> holding this. feature after beta", then "we will hold it, do the record
> for the lanes 3,4, and fix please"); nothing of it was built (`CLIPS.md`
> §16.111; §3 below). This supersedes the lists above that keep lane 5 or
> the saved template before the R list. **The day sum, the session's
> arithmetic**: the block above had lanes 3 to 5 at 2 + 1.5 + 2 = 5.5 days and R1–R12 at 11.5 to
> 13.5, 17 to 19 working days against the 20 weekdays from Monday 30
> November to Friday 25 December. Lane 3 (the 2) was built on Sunday 29
> November, before that count starts; the model-ask fix and lane 4 (the
> 1.5) on Monday 30 November, the first of the 20; lane 5 (the 2) is held
> until after the beta. So nothing of the clip maker section is left
> before the beta. What is left is R1–R12: 11.5 to 13.5 working days
> against the 19 weekdays from Tuesday 1 December to Friday 25 December
> (Tuesday itself partly spent on lane 5's map and this record): 5.5 to
> 7.5 to spare, before whatever the user's tries, the exit readings and
> R12's smoke test find. R13 and R14 (4.5 to 7.5 days) now fit only if
> both sums run near their low ends: 11.5 + 4.5 = 16 of 19 at the lowest,
> 13.5 + 7.5 = 21 of 19 at the highest. The parts of `CLIPS.md` after the
> beta are now 24 days, 30 with phase 4 (`CLIPS.md` §2, the saved
> template's 2.5 added to 21.5 and 27.5). **Still before the beta and not
> done**: the Clean preset's Montserrat, drawn as Helvetica on the
> libass export (the user, 2026-11-30: "the font of helvetica is also fine
> for now"; `CLIPS.md` §16.131; 2026-12-03, later: built on the build
> side, the canvas route, the block of that date below); lane 4's macOS
> CI reading (2026-12-03: green at `330d5f0`, below). **Next**: R1,
> on the user's word (2026-12-03: R1 to R3's rules built 2026-12-01, below);
> beside it the user's own readings (Smart 2 / Smart 3
> by eye in Telugu and Hindi, lane 4's tries, the open `CLIPS.md` §16
> entries, the phase exits). The R list and every estimate in it are
> unchanged. The deadline is unchanged, 25 December 2026; a feature freeze
> about 10 December is the session's suggestion, not confirmed by the
> user.
>
> **2026-12-01, later: the user's decisions for the list below.** Asked
> what comes after the record, and shown the list with its sums, the user
> decided, in their own words where quoted; the day figures are the
> session's estimates and nothing of this is built:
> (1) **R4's cheap route is dropped** (the 3 days), the session's
> recommendation: the app installs its own Python since 2026-10-16 and R1
> lands an ad without beats. In its place the user asked for **a first-run
> setup screen**: "when installing the app for the first time user should
> see all the downloading options python, beirfnt, whiper,graphics,llm API
> or skip for later toglle". The session's reading: one check list on the
> first launch, a row for each thing the app already offers in Settings
> (the AI helper, the speech model, the background-removal model, the
> library pack, the model connection), each with what it unlocks, its size
> and its own press, and a way to skip; everything stays in Settings; every
> download is still the user's press. About 1.5 days. Graphics need no
> download.
> (2) **R7**: "yes the blue icon beta 0.1 your pick": the blue icon the
> user chose on 2026-09-27, and the version `0.1.0-beta.1` (the session's
> pick; this supersedes R7's `0.9.0-beta.1`).
> (3) **R3's rating** and (4) **R12 on both machines** are the user's to
> do ("ill do that 45 min check", "done will do that on both").
> (5) **R13 and R14 only if there is time** ("if we have time for that
> sure"); the user also wants "some fixes in the current one to in the
> strip and flashes", to be discussed then: not specified, not scheduled.
> (6) **Feedback**: R11's log file, and with it a "Report a problem" in
> the Help menu: the user's message, an optional email, the version, the
> system and the last log lines, shown before sending and sent on their
> press; the reports land on the user's own Cloudflare account ("the feed
> back reports to land on cloud flare"); the session asks before deploying
> anything there. About 1 day beside R11's 1. (2026-12-03, later: both
> built on the build side, the receiver written and tested and not
> deployed; R11's notes and the block of that date below.)
> (7) **Updates**: for the beta, a notice on both platforms that a newer
> version is out, with a Download button (R14's version check, moved
> before the beta; about half a day). No silent self-update: on macOS it
> depends on Apple's signing, which the user chose not to pay for
> (2026-09-27), and on Windows the updater checks the installer's
> signature; neither case was test-built. (2026-12-03, later: the notice
> is built on the build side, R11's third note; it cannot show until R7
> and R9, the block of that date below.)
> (8) **R6's pack**: the user will hand-pick the stickers and cut them to
> "some 2, 3 hundred"; R6 waits for their pick. (2026-12-08: R6 was
> built without it, with a `--pick` that builds only the sticker packs a
> pick names; the pick itself is still yours, R6's Built note.)
> (9) **A security review before the beta**, the user's ask (they named a
> tool, Strix; the session advised against it for a desktop app with no
> server, and the user agreed: "so no use of strix since its not a web
> app"): the session's own read-only review of the app, started the same
> day (six attack surfaces, each finding checked by a second reader), then
> its fixes; about 2 days in all. The session's `npm audit` of that day:
> 29 advisories, two of them in what ships (Electron 44.3.0, which the
> advisories want at 44.9.1 or later, and sharp 0.35.4, wanted at 0.35.5);
> the rest are in build and test tools. Nothing was upgraded yet.
> (2026-12-03: the review ended with seven things to fix before the beta,
> B1 to B7; they were fixed on 2026-12-03 (`679786b..9d51c68`), and the two
> packages were updated the same day, Electron to 44.12.1 and sharp to
> 0.35.6 (`cbf64db`); `docs/SECURITY.md`, and the block of 2026-12-03
> below.)
> **The sum with these, the session's arithmetic**: R1–R12 without R4 is
> 8.5 to 10.5 days; the setup screen 1.5, the report 1, the update notice
> 0.5, the security review and its fixes 2, the Clean preset's font 0.5:
> **14 to 16 working days against the 19 weekdays** from Tuesday 1 December
> to Friday 25 December, 3 to 5 to spare before what R12 finds. The order
> the session proposed: R1 to R3; the security fixes with the two updates
> and the font; the log file, the report and the update notice; the setup
> screen; R6 to R9; R10; R12. (2026-12-03, later: everything of this
> order up to the setup screen is built on the build side; the block of
> that date below.)
>
> **2026-12-01, evening, and 2026-12-02: day one built and pushed.** **The
> window's buttons**: with a picture of the recovery bar lying under the
> Mac's close, minimise and zoom buttons, the user wrote "can you check in
> the edge they the close and minimise are overlaping". The session fixed
> it that evening, alone (`330d5f0`: on a Mac out of full screen the
> recovery bar keeps `WINDOW_BUTTONS_ROOM`, 84 px, free at the top left,
> `src/shared/windowButtons.ts`; `WINDOW.md` §3.1's note of that date). CI
> at `330d5f0` green on both runners (run 46782960830: `macos-15` job
> 143125586154, `windows-latest` job 143125586611). The user has said
> nothing of the fix since. **Day one**: on the user's word of that evening
> ("yes as you described itand the feed back reports to land on cloud
> flare. so no use of strix since its not a web app. thank you for that
> info so what goes in the next work flow ?"), R1, R2's items 1 to 5 and
> R3's copy rules were built by one workflow run (per piece a builder, two
> critics and a fixer, then a whole-group review and its fixer): seven
> commits, `d1ed923..baa41a0` (2026-12-01 20:40 to 23:31; 64 files,
> +4298/-257), checked and pushed by the session on 2026-12-02. With no AI
> helper, or a song whose beats cannot be read, the Director still builds
> on the recipe's own tempo and says why on a line of its own (R1). The
> Length box settles when left, a Library item is never cast, each row of
> the Director's list has Leave out / Put back, the recipe without a model
> reads the brief's words before the tone, and every failure on screen is
> a plain sentence from `src/shared/errorText.ts` (R2). A hook that lost
> the name as typed, a line said twice and a call to action too long for
> its card each lose their line or take the brief's own, with a note (R3's
> rules; its 45-minute rating not done). Each, with its commits, tests and
> render checks, is its entry in §2; what the session read, CI and what is
> left open are the note after R3. **The session's readings** at
> `baa41a0`, on the development Mac: typecheck, the full suite (Tests 7345
> passed | 67 skipped (7412)) and the build exit 0. On the harness page in
> the Browser pane (the harness's recipes and stand-in bridge, not the
> app): the census 1271 checked, missing [], and the overlap check "110
> states read at WxH, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0
> sideways" at 1100×680, 1440×900 and 1920×1080. **CI at `baa41a0`**: run
> 46812375964, `windows-latest` job 143225547310 and `macos-15` job
> 143225547699 success. Three pictures taken on the harness page went to
> the user on 2026-12-03 (the Director's list with one row left out, the
> no-beats note on its own line, an error in plain words); they have not
> answered. **The user's hold**, 2026-12-02, night, while the session was
> checking: "please hold th work il sleeop", then "Please hold the work
> I'll sleep will do in morning". The session held; day one was already
> pushed. Nothing of day one has been tried by the user or read in the real
> app, on either machine; its designs are the session's and its agents',
> within R1, R2 and R3 as written, and its choices are `CLIPS.md`
> §16.140-142.
>
> **2026-12-03: the security fixes and the two updates.** The user's go
> that morning: "hey hi how are you lets continue now". **The review**
> (item (9) above; read-only, 2026-12-01; six surfaces, every finding
> checked by a second reader, then ranked; it changed no file) ended with
> seven things to fix before the beta, B1 to B7, two of them rated high (B1,
> a file dropped on the window replacing the editor with that file; B3, a
> project whose values make ffmpeg write a file of the sender's choosing on
> Export) and five medium, a list for after the beta and a list accepted as
> is (`docs/SECURITY.md` §1, §11). **The fixes**, by one workflow run (four
> pieces, each a builder, two critics and a fixer, then a whole review with
> two critics and a fixer): nine commits, `679786b..9d51c68` (09:57 to
> 13:38; 58 files, +5093/-122), checked and pushed by the session the same
> day. B1 and B2: the window stays the editor, and a link opens in the
> browser only when it is https (`679786b`, `0b359be`). B3, B4 and B5: a
> project from a file is read as a stranger's, so a value of the wrong kind
> never reaches a filter, a clip id never leaves its folder and nothing is
> looked for on a share or at an address (`0b86823`, `df32ea7`). B6: the
> media address, `forge-media`, serves only the kinds the editor shows
> (media, fonts, `.svg`, `.cube`) (`7226131`, `c7b3a49`);
> B7: the hosted key goes only to the address it was saved for (`7256977`,
> `1a8943e`); and the whole review's fixes: seven more doors that hand a
> path to the AI helper or a probe refuse a share or an address, and a slow
> regular expression became a loop (`9d51c68`). Each, with the tests that
> guard it, is `docs/SECURITY.md` §2 to §8; what is left is §11. **The
> session's readings** at `9d51c68`, on the development Mac: typecheck, the
> full suite (Tests 7486 passed | 67 skipped (7553)) and the build exit 0;
> on the harness page, the census 1274 checked, missing [], and the overlap
> check 110 states clean at the three sizes (the Settings panel is not one
> of its states, so how the three new key lines wrap at the smallest window
> was not measured). The session's probe in real Electron, the real media
> handler and window guards on a hidden window with a page of the probe's
> own, on the Mac, on Electron 44.3.0 and again on 44.12.1 with the same
> results (not the app, not Windows, not a packaged build, not a dropped
> file), found the picture, video, sound and `.cube` it made loading (the
> picture and the video also with crossOrigin, read back by a canvas), a
> made-up `settings.json`
> refused, every scripted move off the page stopped and only https
> addresses handed on; it also found that a `fetch()` carries no `Origin`
> and is answered, so what binds the media address is its kind rule and B1
> (`SECURITY.md` §7, §10, §14). By reading the new files whole, the session
> found no request of the app's own that the new rules refuse. **CI at
> `9d51c68`**: run 47179136192, `macos-15` job 144513170208 success,
> `windows-latest` job 144513169652 failed, in two tests of
> `tests/windowGuardMain.test.ts` and nowhere else; the fault was in the
> tests (a file's name built with `join`, so with backslashes on Windows),
> fixed in that test file in `17d677c` and proved on the Mac with
> Windows-shaped names. **The two updates** (`cbf64db`, by the session):
> Electron 44.3.0 to 44.12.1 and sharp 0.35.4 to 0.35.6, the two packages
> in what ships that the `npm audit` of 2026-12-01 named (`SECURITY.md`
> §12); typecheck, the suite (the same totals as at `9d51c68`) and the
> build exit 0. They were pushed with `17d677c`, the head CI ran: run
> 47182165265, **green on both runners** (`macos-15` job 144524115689,
> `windows-latest` job 144524116223). So the fixes, the updates and the
> test fix have a green run on both systems at `17d677c`; `9d51c68` itself
> stays red on Windows for the tests' reason. **What changes for the
> person** (every change is `SECURITY.md` §9): a file or a link dropped
> outside the Upload panel, the picture and the timeline does nothing. A
> file on a network share named by its `\\server\share` path is refused at
> import, at relink, at the look picker and by every tool, with "This file
> is on a network share or online, not on this computer. Copy it to this
> computer, or map the share to a drive letter, then try again."; a mapped
> drive letter works, and footage beside a project kept on a share is no
> longer found. The Server boxes in Settings save when left or on Enter,
> not on every letter; Escape also saves, and an address typed and never
> left is lost if the app quits while Settings is open. A hosted key is
> tied to the address it was saved beside: another address keeps it and
> does not send it, and the row says so; a key saved while the box pointed
> at a server on this computer must be entered once more beside the hosted
> address. A model server on another computer of the home network,
> reached over plain http, worked before with any key typed and cannot be
> used now (the session's finding, by reading). The user has tried none of
> it; its designs are the session's and its agents', within the review's
> ranked list, and its choices are `CLIPS.md` §16.143-146.
> **Lane 4** (2026-12-03): lane 4's code has a green macOS CI run at
> `330d5f0` (run 46782960830, `macos-15` job 143125586154), the first
> macOS run since `42fd5a4`'s was cancelled; this supersedes "no macOS CI
> reading" in the block of 2026-11-29 to 2026-12-01.
> **The day sum, the session's arithmetic**, on the figures of the block
> "2026-12-01, later". There, R1–R12 without R4 and R5 (R5 done
> 2026-10-08) is 8.5 to 10.5 days (§1's
> table: R1 0.5, R2 1.5, R3 0.5, R6 0.5, R7 0.5, R8 0.5, R9 0.5, R10 1,
> R11 1, R12 2 make 8.5; the range of 2 read as R8's "0.5 to days", the
> only R figure in §1 with an open upper end, as the block of 2026-12-01
> gives no breakdown); with the
> setup screen 1.5, the report 1, the update notice 0.5, the security
> review and its fixes 2 and the font 0.5 (5.5), 14 to 16 working days
> against the 19 weekdays from Tuesday 1 December to Friday 25 December.
> Done on the build side by the end of Thursday 3 December, three of those
> weekdays: R1 0.5, R2 1.5, R3's rules 0.5 (the 45-minute rating is the
> user's and not done), the security review and its fixes 2, the two
> updates inside that 2: 4.5 days. Left: 14 − 4.5 = 9.5 to 16 − 4.5 = 11.5
> working days (the font 0.5, the log file 1, the report 1, the update
> notice 0.5, the setup screen 1.5, R6 to R9 2 to 4, R10 1, R12 2: 9.5 at
> the low end) against the 16 weekdays from Friday 4 December to Friday 25
> December: 4.5 to 6.5 to spare (3 to 5 in the block of 2026-12-01),
> before whatever the user's tries and R12 find. R13 and R14 (4.5 to 7.5
> days) fit only near the low ends: 9.5 + 4.5 = 14 of 16 at the lowest,
> 11.5 + 7.5 = 19 of 16 at the highest. The R list and every estimate in
> it are unchanged. **Next**, as of this record (at `cbf64db`), in the
> order the block of 2026-12-01 records: the Clean preset's font
> (`CLIPS.md` §16.131); R11's log file, Report a problem and the update
> notice (the session asks before deploying anything to the user's
> Cloudflare; the review's requirements for each are `SECURITY.md` §11);
> the first-run setup screen; R6 (it waits for the user's sticker pick) to
> R9; R10; R12. (2026-12-03, later: the font, the log file, Report a
> problem and the update notice are built on the build side; the next
> order is the block "2026-12-03, later" below.) The deadline is
> unchanged, 25 December 2026; a feature freeze about 10 December is the
> session's suggestion, not confirmed by the user.
> **What the user is asked to try** (2026-12-03; tries, not exits; nothing
> of either list is reported yet). *Day one*, as the session gave it on
> 2026-12-03: on the Mac first, in the development app, with the AI helper
> NOT installed and no model server running:
> 1. Import nine phone clips and a song on an audio track, open Director
>    and type "Priya & Arjun wedding" as the Product: the hint under Recipe
>    ends "(an urgent tone is always Energy).".
> 2. More, then Length: type 3, then 0: the box shows 30, never 60; Escape
>    puts back the brief's length; the tooltip reads "From 6 to 90 seconds".
> 3. Direct: Wedding highlight, the standard cut, and on a line of its own
>    "Cutting on the song's beats needs the AI helper, so the cuts follow
>    the recipe's own tempo. Install it in Settings, then direct again."; no
>    "Error invoking", no folder path; an ad of about 30 s.
> 4. Leave out on one clip: the row struck through, "8 of 9 in the ad";
>    Direct again: the clip is not in the ad and still in Upload; Undo
>    restores it.
> 5. Drag a Library sticker onto the timeline: it is not under "Your
>    pictures, in order".
> 6. Beat sync (with and without Cut to the words) and One photo: the
>    install line, nothing built. Grid split and Strip flashes build, and
>    their toast ends "Install it in Settings, then try again.".
> 7. Transcribe: "The AI helper is not installed. Install it in Settings,
>    then try again."
> 8. A local model server with NO model loaded, then Direct: copy the
>    note's exact words for the session (`PLAIN_SERVER_REFUSED`, which
>    mentions the key, or `PLAIN_SERVER_NOT_FOUND`, which names the endpoint
>    and the model, is expected).
> 9. Fetch a long link and turn the network off mid-download: "The
>    internet could not be reached. Check the connection, then try again."
> 10. Export the ad and play it: the length asked, the cuts in it.
> 11. After a minute of unsaved work, crash the page from DevTools
>     (`process.crash()`): the dialog "The window closed unexpectedly";
>     closing does not ask to save; on reopening, the recovery bar offers
>     the work and clears the window's buttons.
> Then on the Surface (the development app, with no real Python): steps 3,
> 6 and 7 say the AI helper could not start or the beats could not be read,
> never "code 9009"; step 9; step 10 on the 2018 ffmpeg. Last, R3's
> 45-minute blind rating on the Mac (`npm run eval:rate`, then `npm run
> eval:report`), which is the user's.
> *The security fixes*, the whole review's fixer's ten steps: on the Mac in
> `npm run dev` first, then in the CI-built packaged app; then on the
> Surface, the development app, then the CI installer:
> 1. A drop outside the drop areas: a photo from Finder or Explorer onto
>    the Shelf's tiles, the Curve tray, the OUTPUT strip and the Settings
>    panel, then a `.html` file and a link dragged from a browser, also onto
>    a slider and a check box: nothing happens, the pointer shows
>    not-allowed, the editor stays.
> 2. The drop areas: a photo onto the Upload panel, the preview and the
>    timeline imports and places as before; a folder on the Upload panel
>    becomes a project folder; a tile between folders, a Library sticker
>    onto the timeline, a Graphics drawer tile onto the preview all work;
>    words dragged from a browser into the Settings Server box go in.
> 3. A voice-over on each machine: the microphone prompt (the first time,
>    on the Mac), the take records and plays back. In the development app
>    the detached DevTools still opens (measured by the session's probe on
>    the Mac) and its console and a reload of the editor work (the reload
>    inside the real development app not read).
> 4. Links: each link in Settings and Help › Report an Issue open in the
>    browser and the editor stays; Show in Finder (Mac) or Show in Explorer
>    (Surface) on a media tile opens the folder with the file selected.
>    (2026-12-08: Help › Report an Issue is gone; the link is a line in
>    the Report card, R11's second "Changed 2026-12-08" note.)
> 5. Old projects: three saved before this update (one from each machine,
>    one carried across) open with every clip, title, graphic, moment,
>    caption look, grade, look, mask, keyframe, voice and folder as it was,
>    and nothing newly missing; each exports and looks and sounds the same;
>    a Library title and an animated text rebake and export after a canvas
>    size change; a text clip cut many times from the left bakes; custom
>    caption faces and colours export the same.
> 6. Every tool on a local file: Direct on a local song, a reel with lyrics
>    (split and words), a card's beats, Transcribe with Whisper, a depth
>    photo bake, Find the subject, and placing Library stickers, titles and
>    colour cards, each as before.
> 7. Shares, on the Surface: a clip from File Explorer's Network pane (a
>    `\\NAS\share` path) gives the share sentence and imports nothing; the
>    share mapped to Z: imports, plays, exports, and Transcribe, Direct and
>    the depth bake work from it; relinking to a file on the share and
>    picking a `.cube` there give the same sentence; a project opened by
>    its `\\` path shows its footage missing, relinkable from the drive
>    letter.
> 8. Media of every kind: a `.MOV`, an `.mp4`, an upper-case `.JPG`, a
>    `.HEIC`, a `.png`, a `.webm` and a song import, play or show, with
>    thumbnails, scrubbing and sound; the grade sliders on a photo, a
>    built-in look, an `.svg` emoji sticker, a clip sticker (its cut-out
>    transparent), a wipe, an sfx, a 3D prop, a moment, a carousel graphic,
>    Best clips' thumbnails; a photo seen first in the Media pool, then
>    graded: the slider moves the picture. On the Surface also clips from an
>    SD card, a mapped drive and a OneDrive folder. On the Surface's
>    PACKAGED app, the `Origin` and `Referer` of a `forge-media` request for
>    a graded picture, from DevTools › Network, written down for the
>    session (on the Mac the probe measured them: `SECURITY.md` §7).
> 9. The key: in Settings, LM Studio (127.0.0.1:1235) and Ollama answer as
>    before, nothing re-entered; a saved hosted key works with its saved
>    address; an address typed letter by letter asks nothing until the box
>    is left or Enter; another host, then leave: "Your key was saved for
>    another server address. Enter it again for this one."; the old address
>    back: the key works; the box cleared and left: "Add the endpoint and
>    your key in the Director settings"; a new hosted address, the key
>    pasted, Save: the row is ready; the three new lines wrap cleanly at
>    the smallest window. A hosted key saved while the box pointed at LM
>    Studio must be entered once more beside the hosted address: expected.
> 10. In the development app, a link dragged from a browser onto a slider
>     and onto a check box: the editor stays, the pointer shows not-allowed.
>
> **2026-12-03, later: the log file, Report a problem, the update notice
> and the Clean captions' face.** The user's three sentences of that day,
> in order, and what the session did at each. In the afternoon, told the
> security fixes were pushed with CI green and this build running: "once
> this todays work is complete ill do your check list on both" (the Mac
> and the Surface); the session wrote that one list, `docs/CHECKLIST.md`
> (below). About 16:13, while the build was on its third piece: "can you
> hold the work will do in one hour"; the session stopped the workflow at
> once, pieces 1 and 2 committed, piece 3 (the update notice) stopped
> mid-build with its work uncommitted. In the evening: "lets continue
> now"; the session put piece 3's unfinished work back in the tree and
> resumed the same run from piece 3. That is all the user has said of
> this build; they have tried none of it, and its designs are the
> session's and its agents', within the decisions (6) and (7) of
> 2026-12-01 above. **The build**: one workflow run (per piece a builder,
> two critics and a fixer, then two critics and a fixer over the whole,
> every agent on Opus 5.5), nine commits on `17d677c`, `cae2057..075df5c`,
> checked and pushed by the session with `e866905`. The log file (R11;
> `cae2057`, `fcbf50c`): `userData/logs/main.log`, three files of 1 MB at
> most, written from main's errors and warnings, every failed channel, the
> page's errors and warnings, a job's end with ffmpeg's last 40 lines and
> the AI helper's start and stop, with the saved keys, key shapes, account
> folders and the home taken out of every line; Help › Show Logs. Report a
> problem (`c8453ab`, `e7f473b`): Help › Report a Problem… opens a card
> that shows what Send would send, and nothing is sent before Send; its
> receiver, `cloud/report`, is written and tested and NOT deployed. The
> update notice (`b4837c3`, `efc181b`): a Settings row, `Updates`, with
> Check now, and in a packaged app one check of GitHub's release list
> about 15 s after the window shows; a bar when a newer version is out
> (2026-12-08: the check reads the owner's own update file,
> `https://downloads.3dit.meme/latest.json`, not GitHub; R11's note on the
> update notice, "Changed 2026-12-08").
> The Clean captions' face (`259e62b`, `5be7cb4`): a one-look caption
> track in one of the 14 library families libass cannot find by name,
> Clean's Montserrat among them, is drawn by the canvas route (`CLIPS.md`
> §16.131). The whole review's fixes are `075df5c`. Each is R11's entry in
> §2 (its Built note and the two built notes after it, Report a Problem
> and the update notice), with `docs/SECURITY.md` §15 and
> `docs/EFFECTS.md` §66. **The session's readings** at `075df5c`, on the
> development Mac: typecheck, the full suite (Test Files 475 passed | 6
> skipped (481), Tests 7737 passed | 67 skipped (7804)) and the build exit
> 0. On the harness page in the Browser pane (not the app): the census
> 1314 checked, 12 skipped, missing [], and the overlap check "119 states
> read at WxH, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways" at
> 1100×680, 1440×900 and 1920×1080 (nine states new), three of the new
> states also looked at on that page. The session's probe in real Electron
> (the log, report and update modules bundled as they stood at `075df5c`,
> a hidden window and channels of its own, a temp userData and a made-up
> key, on the Mac; not the app, not Windows, not a packaged build) found
> the file made with its start line, each failed channel written to it,
> the made-up key, the account name and the home folder 0 times in the
> whole file, no request from the card's preview or Copy (the report was
> never sent), and the update check's one GET answered 200 with an empty
> list (R11's notes). **Two findings change what is left.** GitHub holds no release of
> the project at all (a `v*` tag builds installers as CI artifacts only),
> so no notice can show until R7 sets the version below the next release
> and R9 publishes one (R7's and R9's notes; `docs/PACKAGING.md`)
> (2026-12-08: no GitHub release is needed any more; a notice shows when
> `latest.json` on downloads.3dit.meme names a newer version, written by
> `scripts/publish-downloads.mjs`; R9's "Changed 2026-12-08"). And in
> an installed build the fonts folder libass is given is the app's own
> (`src/main/fontsDir.ts`), where a CI-built installer carries the two Noto
> faces, so Pop's Anton, Bold centre's Bebas Neue and Paytone One may
> burn in a fallback face on a beta machine; the session folds it into R6 (R6's note; `CLIPS.md`
> §16.152). **CI at `e866905`** (this build with the earlier record's docs
> and `CLAUDE.md`): run 47229198081, **green on both runners**, read by
> the session about 20:20 (`macos-15` job 144691471189, `windows-latest`
> job 144691471669; the installer job skipped, as on every push that is
> not a `v*` tag); `d6258f9` (`docs/CHECKLIST.md`) is docs only and
> started no run. This build's choices are `CLIPS.md` §16.147-152 (the
> check list asks §16.147, §16.148 and §16.150). **What changes for the
> person**: Help gains Show Logs and
> Report a Problem… beside Report an Issue, and Settings a row `Updates`
> (2026-12-08: Report an Issue is gone, the link is inside the card; the
> top block of that date).
> A log file, `userData/logs/main.log` (with `main.1.log` and `main.2.log`,
> 1 MB each), now exists on every machine that runs the app, development
> or packaged, and it keeps media file names (2026-12-08: no longer; most
> become `[file].<ext>`, R11's first "Changed 2026-12-08" note). A packaged app with the
> switch "Tell me when a new version is out" on (the default) asks GitHub
> for the release list once a run, about 15 seconds after its window
> shows: the one request the app makes that nobody pressed; the
> development app never does (2026-12-08: it asks
> `https://downloads.3dit.meme/latest.json` instead, at the same moment). Send fails today with "The report could not
> be sent. Press Copy to keep it, and send it another way.", because the
> receiver is not deployed (2026-12-08: deployed by the session, and the
> sentence now ends "then paste it on the project's GitHub page."; Send
> from the app not yet pressed; later on 2026-12-08, `bb480c7`: the
> sentence is back to "…and send it another way." and the card has no
> GitHub line). A one-look Clean track now exports in
> Montserrat, the preview's face, instead of Helvetica, about 9% taller
> and 13 px higher than before (the agent's figures), and its export's
> ffmpeg pass took about 4× as long in the agent's measurement
> (`docs/EFFECTS.md` §66); the OUTPUT note adds "Burned in, these captions
> would come out in another font.".
> **The day sum, the session's arithmetic**, on the figures of the block
> of 2026-12-03 above: there, 4.5 of the estimated days done on the build
> side by the end of Thursday 3 December, and 9.5 to 11.5 working days
> left (the font 0.5, the log file 1, the report 1, the update notice 0.5,
> the setup screen 1.5, R6 to R9 2 to 4, R10 1, R12 2) against the 16
> weekdays from Friday 4 December to Friday 25 December. This build did
> the first four, 0.5 + 1 + 1 + 0.5 = 3 days, on that same Thursday (three
> weekdays used in all). Done: 4.5 + 3 = 7.5 days. Left: 9.5 − 3 = 6.5 to
> 11.5 − 3 = 8.5 working days (the setup screen 1.5, R6 to R9 2 to 4, R10
> 1, R12 2 and what it finds: 1.5 + 2 + 1 + 2 = 6.5 at the low end) against
> the same 16 weekdays: 16 − 8.5 = 7.5 to 16 − 6.5 = 9.5 to spare, before
> whatever the user's tries and R12 find. Checked: 7.5 done + 6.5 to 8.5
> left = 14 to 16, the block of 2026-12-01's sum. New work found that day
> and not in these figures, the session's estimates: the installed build's
> caption fonts, half a day, inside R6; publishing a GitHub release in R9,
> small; deploying the receiver if the user says yes, a quarter of a day
> with them. The R list and every estimate in it are unchanged; the
> deadline is unchanged, 25 December 2026. **Next**, in order: the user's
> check list on both machines and their four answers (`docs/CHECKLIST.md`;
> `CLIPS.md` §16.147, §16.148, §16.150 and §16.143); the first-run setup
> screen (it must save a hosted key through `setDirectorSettings` with its
> address); R6 (it waits for the user's sticker pick; now also the
> installed build's fonts) to R9 (R7: the name 3dit, the blue icon,
> `0.1.0-beta.1`; R9 publishes a release); R10 (the tester guide: say "map
> a drive letter", and how to send a report); R12 with the user. The four
> "Next" lines the earlier record wrote (the font, the log file, the report
> and the update notice first) carry a dated addition where they stand.
> (2026-12-08: the four answers are in, and everything of this order up to
> R12 is built on the build side; what is next is R12 with you, the block
> of 2026-12-08 below.)
> **What the user is asked to try, this build** (2026-12-03, later; tries,
> not exits), the whole review's fixer's eleven steps. On the Mac, in the
> development app (`npm run dev`):
> 1. Help › Show Logs: Finder opens with `main.log` selected; its newest
>    `started` line reads `<time> info app <name> 1.0.0 started
>    (development); darwin <version>, arm64; Electron 44.12.1, Chrome …`.
>    (2026-12-08: the version is `0.1.0-beta.1` since R7.)
> 2. File › Open… on a file that is not a project, then Show Logs again: a
>    line `<time> error ipc project:… failed: …`; neither the account name
>    nor `%20` anywhere in the file, folders read `~`.
> 3. Help › Report a Problem…: the cursor is already in "What happened?";
>    Version, System (`macOS <version>, Apple silicon`) and the last log
>    lines; "Include the last lines of the log" off takes the box away, on
>    brings it back.
> 4. Type a line, Copy, paste into TextEdit: the same report. Send: "The
>    report could not be sent. Press Copy to keep it, and send it another
>    way.", no address, no code, Copy still there. A bad email, then Send:
>    "That email address does not look right. Check it, or leave the box
>    empty.". Escape closes the card; in full screen the window stays full
>    screen.
> 5. Settings › Updates: "Version 1.0.0", the switch on, Check now. Check
>    now: "You have the newest version."; with Wi-Fi off, one plain sentence.
>    No update bar ever appears in the development app. (2026-12-08:
>    "Version 0.1.0-beta.1" since R7.)
> 6. OUTPUT › Clean, one look, export a clip: the captions in Montserrat at
>    the preview's size and place, not Helvetica, and the caption note
>    includes "Burned in, these captions would come out in another font.".
>    Pop (Anton) and Bold centre (Bebas Neue) export as before.
> Then on the Surface (`git pull` first; check
> `node_modules/electron/dist/electron.exe`):
> 7. Steps 1 and 3 to 5 again: System reads `Windows 11, x64`; `main.log`
>    holds no `Users\<name>`, no `Users/<name>` and no `%20`.
> 8. An export made to fail: `… job failed after X s; ffmpeg's last N lines
>    follow`, then up to 40 `ffmpeg:` lines, temp folders as
>    `~\AppData\Local\Temp\…`, not `C:\Users\NAME~1`.
> 9. With the font library copied into `assets/fonts`, `npx vitest run
>    tests/integration/libassFaces.int.test.ts`, then read
>    `tests/output/libass-faces/README.txt`: Futura, Copperplate and Impact
>    Label SWL Reversed are the ones to watch (the 2018 Windows libass's
>    rule is unmeasured).
> Last, waiting on R7 and an installed build:
> 10. After R7 (`0.1.0-beta.1`), a packaged build with a newer `v`-tagged
>     pre-release on GitHub: about 15 s after launch a bar "<name>
>     <version> is out." clear of the red, yellow and green buttons, alone
>     and under the recovery bar; Download opens
>     `https://github.com/spyki-a/forge/releases/tag/<tag>` in the browser;
>     Later hides it, and it does not come back after a restart until a
>     newer tag exists. (2026-12-08: the bar reads `latest.json` on
>     downloads.3dit.meme, not a tag, and Download opens
>     `https://3dit.meme/download`.)
> 11. An installed build: export Pop and Bold centre and look at the face
>     (libass sees only the Noto faces there; §16.152).
> The short list for both machines that the user asked for ("once this
> todays work is complete ill do your check list on both") is
> `docs/CHECKLIST.md`, the session's: 31 steps in five parts and four
> decisions, a shortening of this list and the two above. Nothing of any
> of the three lists, or of the check list, is reported yet.
> (2026-12-08: for you, the lists above are superseded by the one final
> check list, `docs/CHECKLIST.md`, rewritten 2026-12-08, which folds in
> what still matters of them. You reported on 2026-12-08 having tried
> some of the list of 2026-12-03 on the Mac, where "they worked", and none
> on Windows; nothing else is reported.)
>
> **2026-12-08: your four answers, the receiver, and everything that was
> left to build.** Your words that day, as they stand: "1) i agree, but i
> did not tried 2) take them off 3) what do you recommend 4)yes keep on in
> the help card, and one inside it ... ill be honest i did tired some on
> the mac they worked and in the windows i didnt tried ... so wil will
> finish all the work and give the final check list after the work". How
> the session read each, and what it did. (1) `CLIPS.md` §16.147, the
> receiver: yes. The session deployed it on your Cloudflare the same day,
> through your Terminal: the `REPORTS` KV namespace bound in the site's
> `wrangler.toml`, `functions/api/report.js` identical to
> `cloud/report`'s, the `RATE_SALT` secret set (never shown), the site
> redeployed. Read afterwards: GET `https://3dit.meme/api/report` 405
> `{"ok":false}`; one test POST 200 `{"ok":true}`, stored and left there
> (its text says "Safe to delete"); a `text/plain` POST 415; the front
> page 200. Send from the app itself has not been pressed. (2) §16.148:
> media file names are taken out of the log (`6850863`, `20b7d51`,
> `48bacf0`). (3) §16.143: you asked for a recommendation, so it is not an
> answer. The session recommended keeping the rule (a key goes only to an
> https address or to this computer) and proceeds on it: the session's
> recommendation, in force unless you say otherwise; the entry stays open.
> (4) §16.150: Help keeps one report item, `Report a Problem…`, and the
> GitHub issues link is inside its card (`6850863`, `20b7d51`; later that
> day taken out again, `bb480c7`, the block of 2026-12-08/09 below). Of the
> check list of 2026-12-03 you had tried some on the Mac ("they worked")
> and none on Windows; nothing more of it is reported. And you asked for
> no more lists mid-way: all the work first, then one final list, which
> is the one final check list, `docs/CHECKLIST.md`, rewritten 2026-12-08.
> **The two runs** (per piece a builder, two critics and a fixer, then two
> critics and a fixer over the whole). Run A, seven commits
> `e35b5a7..48bacf0`: file names out of the log and one Help item (R11's
> two "Changed 2026-12-08" notes), R7 (the name 3dit, the id
> `meme.threedit.app`, the blue icon, `0.1.0-beta.1`), the first-run setup
> card ("The first-run setup screen", in R4's cheap route's place in §2),
> and the whole review's fixes. Run B, nine commits `48bacf0..81aab0a`: R6
> (the pack's fonts and licences, pack v2 built and not uploaded, libass
> handed the pack's fonts folder on an installed build), R8 (ad-hoc
> signing with four entitlements and a CI signature check, the Mac icon's
> margin, one taskbar button), R9 (a draft pre-release from a pushed `v*`
> tag, never run), R10 (Auto asks LM Studio first, and the tester guide,
> `docs/TESTERS.md`; the Ollama run not made), and the whole review's
> fixes. Each is its entry in §2; what the session read and what was left
> open are the two notes after R11, "What the session read, 2026-12-08"
> and "Left open, 2026-12-08". `docs/SECURITY.md` §16 has what the log
> takes out, keeps and lets through, the receiver, the new channels, the
> pack and the signing; `docs/PACKAGING.md` "The beta's name, signing and
> release (2026-12-08)"; `docs/ASSETS.md` what a pack may carry and pack
> v1 against v2. Then the session's own `252e8f9`, after CI came back red
> on `macos-15` (`docs/REFERENCES.md`, the CI part). **The session's
> readings**, on the development Mac: typecheck, the full suite and the
> build exit 0 at `48bacf0` (Tests 7826 passed | 67 skipped (7893)) and
> at `81aab0a` (Tests 7930 passed | 67 skipped (7997)). On the harness
> page in the Browser pane (not the app), the same at both heads: the
> census 1347 checked, 12 skipped, missing [], and "126 states read at
> WxH, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways" at
> 1100×680, 1440×900 and 1920×1080. The session's probe in real Electron
> 44.12.1 (the real log writer, channel wrapper and console capture
> bundled from `src`, a window and channels of its own, on the Mac; not
> the app, not Windows, not a packed build) found in `main.log` none of
> its fifteen personal words, no key and no account name. **CI**: at
> `48bacf0` (run 48131332876) `windows-latest` passed and the `macos-15`
> job was cancelled by GitHub before it started, for want of a runner, so
> `48bacf0` has no macOS reading. At `81aab0a` (run 48164016488)
> `windows-latest` passed, with R6's libass reading, and `macos-15` failed
> in one file, `macSignatureCheck.int`, because `npm ci` had left
> Electron's binary out on the runner; the session's `252e8f9` fetches it
> before the suite. At `252e8f9` (run 48184928230) `windows-latest` passed
> and `macos-15` failed one assertion: the case signed with library
> validation on started on the runner, which does not enforce it (R8's
> note). The session's second fix, `25aedcc`, pushed to `main` that day,
> asserts that refusal only off CI; its CI reading was not in at the time
> of this record.
> Read later the same day: at `25aedcc` CI was green on both runners
> (`windows-latest` job 147910956346, `macos-15` job 147910956908; the
> installer and draft release jobs skipped), the first macOS pass since
> `e866905`. The Mac job's notice "mac signature: the start with library
> validation on" reads "NOT refused (the script's exit 0); System Integrity
> Protection status: disabled.": so it is measured that the `macos-15`
> runner has System Integrity Protection off and starts an app whose library
> validation is on, which the development Mac (protection on) refuses.
> **What changes for the person.** The app is called 3dit
> on screen and in its installers' names, version `0.1.0-beta.1`, and an
> installed copy keeps its data in a folder `3dit`
> (`~/Library/Application Support/3dit`, `%APPDATA%\3dit`), not `forge`,
> so an installed copy starts with empty settings; the development app
> keeps `forge`.
> A card, "Set up 3dit", opens by itself on the first launch of each data
> folder (the development one included); opening it asks only statuses
> and nothing downloads without a press. The log no longer holds media
> file names or your folders: most names become `[file].<ext>`, and a
> title or a bare name with spaces can still get through (`SECURITY.md`
> §16 (a)). Help has one report item, `Report a Problem…`; the issues link
> is a line in its card (later that day gone: the card opens no link,
> `bb480c7`), Copy leaves the email out, and Send now goes to
> the deployed receiver (read by the session's own requests; Send from the
> app not yet pressed). On Auto the Director asks LM Studio (an OpenAI-shaped
> server on this computer) before Ollama, so a person running both now
> gets LM Studio. A tester's Mac is expected to refuse the downloaded app
> once (signed ad hoc, not notarised; Gatekeeper not yet run for real),
> and `docs/TESTERS.md` says how to open it from
> Privacy & Security. **Not done, and never run.** Nothing of a packed
> app has been read by anyone: no installer has been built from these
> commits. The Mac signature step, the release job (no tag and no release
> exist), gh's real "release not found" words, SmartScreen, Gatekeeper,
> the microphone prompt, the Dock icon, the taskbar button and the
> uninstaller are built and tested by the suite where they are, and not
> yet run for real. Pack v2 exists only on the development Mac's disk;
> `BUILT_IN_MANIFEST` still names v1.
> *(Done later on 2026-12-08, on your "yes go ahead": v2 was uploaded as
> release `assets-v2` on `spyki-a/forge-assets`; the session fetched it with
> no credentials, 54,609,954 bytes and the same sha256;
> `BUILT_IN_MANIFEST`'s library record now names v2 and both sizes in
> `docs/TESTERS.md` read 52 MB. `assets-v1` is still up: whether it comes
> down is your choice.)*
> R10's Ollama run was not made (after
> the beta). R12 has not started. **The day sum, the session's
> arithmetic**, on the figures of the block "2026-12-03, later": there,
> 7.5 estimated days done on the build side and 6.5 to 8.5 left (the setup
> screen 1.5, R6 to R9 2 to 4, R10 1, R12 2 and what it finds), against
> the 16 weekdays from Friday 4 December to Friday 25 December. Both runs
> were built on Tuesday 8 December, the third of those weekdays (Fri 4,
> Mon 7, Tue 8): the setup screen 1.5, R6 to R9 2 to 4 (R6, R7 and R9 at
> 0.5 each in §1's table and R8's "0.5 to days" taken as 0.5 to 2.5,
> which is how 2 to 4 adds up; the blocks of 2026-12-03 state the 2 to 4
> without its parts), R10 1 (counted whole, though its Ollama
> run moved after the beta): 1.5 + 2 + 1 = 4.5 to 1.5 + 4 + 1 = 6.5.
> Beside the list and in no figure: your two answers' changes, the
> receiver's deploy, and the three items that block found "not in these
> figures": the installed build's caption fonts, built inside R6 (not read
> on an installed build); the release, of which R9 built the job (never
> run; the release itself waits on your tag and Publish (2026-12-08, later: on
> the publish script, not Publish), inside R12); the
> deploy, done. Done: 7.5 + 4.5 = 12 to 7.5 + 6.5 = 14 of the
> estimated 14 to 16. Left: R12, 2 days and what it finds (12 + 2 = 14,
> 14 + 2 = 16: the block of 2026-12-01's sum, checked), with these steps
> inside it, each needing you: the pack v2 upload and the manifest's move
> to it; a manual CI run for the two installers; your pass through the
> final check list on both machines; the fixes it finds; the tag
> `v0.1.0-beta.1`; your Publish (2026-12-08, later: Publish announces
> nothing, the draft being only the archive; a version reaches testers
> through `scripts/publish-downloads.mjs` on your storage, the block of
> 2026-12-08/09 below). Weekdays left from Wednesday 9 December
> to Friday 25 December: 13 (9, 10, 11, 14 to 18, 21 to 25). 13 − 2 = 11
> to spare before what R12 finds. The R list and every estimate in it are
> unchanged; the deadline is unchanged, 25 December 2026. **What needs
> you**, in this order; nothing of it is done or agreed. (1) One yes, for
> two actions, asked when the session hands over the final check list:
> uploading `dist/assets-v2/library.tar.gz` as release `assets-v2` on
> `spyki-a/forge-assets`, and starting a manual CI run (Actions > CI > Run
> workflow on main) that builds the two installers. After the upload the
> session checks an unauthenticated fetch, the bytes and the sha, moves
> `BUILT_IN_MANIFEST`'s library record to v2, changes both "57 MB" in
> `docs/TESTERS.md` to 52 MB, runs the suite, commits and pushes; the
> manual run is started on that commit. (Answered later on 2026-12-08:
> "yes go ahead"; both done that day, at `4baaa71`; the block of
> 2026-12-08/09 below.) (2) The final check list,
> `docs/CHECKLIST.md`, once on the Mac and once on the Surface, on the
> INSTALLED app from that run's installers. (3) After a clean pass and its
> fixes: your word for the tag `v0.1.0-beta.1` (CI then makes a DRAFT
> pre-release) and your own press on Publish. (2026-12-08, later: the
> draft is now only the archive and Publish announces nothing; a version
> reaches testers when `scripts/publish-downloads.mjs` puts its installers
> and then `latest.json` on your storage, by hand; and the installers for
> the check list come from your storage too: the block of 2026-12-08/09
> below.) (4) Your choices, none
> blocking the build: whether `assets-v1` comes down (`CLIPS.md`
> §16.153); Settings > Actions > General > Workflow permissions set to "Read
> repository contents" (§16.154); the sticker pick ("some 2, 3 hundred",
> your words of 2026-12-01); a line about reports and the update check on
> 3dit.meme's privacy page (§16.155); the site serving its own
> `wrangler.toml` and `README.md` (§16.156); R3's 45-minute rating;
> §16.143 if you want the rule changed. **Held, or after the beta,
> unchanged**: lane 5, held by you; Florence-2, B-roll, MP3 320 / 128,
> captions on the timeline, the hand spike and phase 4; R13 and R14;
> `docs/SECURITY.md`'s after-the-beta list; the rename of the `[forge]`
> tags in log lines; a real Ollama run; §3's "Added 2026-12-08".
>
> **2026-12-08/09: pack v2 up, the first installers built, and the app off
> your GitHub.** Your words, as they stand, in order, and what the session
> did at each. On 2026-12-08: (1) "yes go ahead", to the one yes above
> (pack v2 as release `assets-v2` on `spyki-a/forge-assets`, and a manual
> CI run for the two installers). Both were done that day: v2 uploaded, the
> manifest moved to it in `4baaa71` (CI green on both runners), and the
> manual run 48201968067 at `4baaa71`, all green: installer
> (`windows-latest`) job 147964062837 and installer (`macos-15`) job
> 147964062944, the Mac signature step passing on a real pack; artifacts
> `forge-macos-15` 164,958,336 bytes and `forge-windows-latest`
> 159,007,331 bytes (zipped, kept 14 days). Nobody installed them, and
> they are superseded: that build still read GitHub for updates and packs.
> (2) "so how to put directly in the website and atttached the link
> cloudflare?", then "no in the cloudflare we have 10 on the storage on r10
> or something link they offer we can directly host there": you chose
> Cloudflare's storage (R2) for the installers; then "r2 is on now".
> (3) "yes connect downloads.3dit.meme and put the test installers on r2".
> (4) The zone id of 3dit.meme, given so the domain could be connected,
> "and also i dont want to add the git link my site everything in the
> cloudflare becauuse after it ill keep the repo private only in the
> website stays public". (5) "im sorry we shoudve discussed it before".
> (6) To the session's three points (the Report card loses its GitHub
> line; the download page; when the repository goes private): "yea i
> understand 1) got it 2) sure i have it on another chat ill desigin the
> site there no worries 3) im saying in general not private right away it
> stays we can use it". So the repository stays PUBLIC for now and CI is
> unchanged; it goes private at a time you have not named; and
> `https://3dit.meme/download` is yours to design and deploy, in another
> chat: the session does not build it. On 2026-12-09: (7) "ill go with
> your recommendation", to building the nine small fixes of
> `docs/PRODUCT.md` §7 before the final installers. They were approved
> that day and are being built while this is written; nothing of them is
> in this record. *(2026-12-09, later: built, `8614c95..9e3d294`, and
> pushed at `e56fff9`, CI green on both runners; the block of 2026-12-09
> below.)* **On your Cloudflare, made by the session on those
> words**: an R2 bucket, `3dit-downloads`, served at
> `https://downloads.3dit.meme` (the custom domain connected 2026-12-08,
> minimum TLS 1.2), public read, no listing (the root and a missing object
> answer 404); the twelve asset packs, the same files as on GitHub,
> uploaded 2026-12-08 from your Terminal with `npx wrangler r2 object put
> 3dit-downloads/<path> --file <f> --content-type … --remote` (wrangler
> 4.172.1, your own sign-in; the session holds no key),
> `packs/assets-v2/library.tar.gz` and eleven under `packs/stickers-v1/`,
> each downloaded back afterwards with its size and sha256 equal to the
> manifest's; and on 2026-12-09 the update file, `latest.json` (below).
> What the session may put there without asking again: packs, installers
> and `latest.json`; anything else on your Cloudflare still needs your
> word. **The build** (one workflow run: per piece a builder, two critics
> and a fixer, then two critics and a fixer over the whole; the session's
> design and its agents'), eight commits on `main`, `528cbea..aeaff11`:
> piece 1, `528cbea` (the update check reads your own update file),
> `bb480c7` (the Report card loses its line to the project's GitHub page),
> `2673002` (the critics' fixes); piece 2, `d41a826` (the twelve packs come
> from your own storage), `50cf83b` (the tester guide names the packs'
> download host), `63ff2d2` (the publish script), `3cc4b98` (the critics'
> fixes); `aeaff11` (the whole review's fixes, the last code commit). Each
> is its "Changed 2026-12-08" note in §2: R6 (the packs), R9 (the release),
> and R11's two (the Report card; the update notice); `docs/SECURITY.md`
> §17 has the requests, the guard test and the publish script;
> `docs/PACKAGING.md` and `docs/ASSETS.md` their parts. `docs/TESTERS.md`
> was changed inside the build, piece 1 for the update and report
> sentences (`tests/testersGuide.test.ts` holds every bold span to `src`,
> so the suite would have gone red otherwise) and piece 2 for the packs'
> host. Then three docs-only commits: `8049a62` and `b8f6680`,
> `docs/PRODUCT.md` (the app as it stands, section by section, for you and
> the website, written at `4baaa71`), and `50cf8fb`, `docs/CHECKLIST.md`'s
> download, report, update and library steps brought to the move and two
> lines of `docs/PRODUCT.md`. **The session's readings**, on the
> development Mac at `aeaff11` on 2026-12-09: `npm run typecheck` exit 0;
> `npx vitest run` exit 0, Test Files 495 passed | 6 skipped (501), Tests
> 8007 passed | 68 skipped (8075) (491 passed | 6 skipped (497) and 7930
> passed | 67 skipped (7997) at `4baaa71`); `npm run build` exit 0. On the
> harness page in the Browser pane (not the app): `__forgeCensus()` 1345
> checked, 12 skipped, missing [] (1347 at `4baaa71`: the two labels gone
> are "Or write it on the project's GitHub page." and "That page is
> public."); `__forgeOverlapCheck()` on a fresh page "126 states read at
> W×H, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways" at
> 1100×680, 1440×900 and 1920×1080; BestClips ok, TileFile ok with 77
> checked, Look ok ("15 of 15 cases pass"), CaptionLooks and Foldout ok.
> Looked at on that page at 1440×900: the Report card in its failed state
> (no word "GitHub" in the page's text, no link element, the restored
> sentence) and Settings > Updates with a newer version offered (Download
> drawn). **Your storage, read with `curl` on 2026-12-09** (no `-L`, no
> credentials): the twelve packs at the code's final addresses each 200
> directly, Content-Length equal to the manifest's bytes, no Location
> header; the smallest, `stickers-spongebob-cutaways.tar.gz` (438,123
> bytes), fetched whole, its sha256 equal to the manifest's; objects served
> with `cf-cache-status: DYNAMIC` (read on a pack);
> `https://downloads.3dit.meme/packs/assets-v2/manifest.json` 404 with no
> redirect, so the built-in list stands. `latest.json` was uploaded by the
> session on 2026-12-09 from your Terminal with `--content-type
> application/json --cache-control "public, max-age=60"`, and read back:
> 200 directly, `content-type` application/json, `content-length` 62,
> `cache-control` `public, max-age=60`, the body exactly
> `{"version":"0.1.0-beta.1","page":"https://3dit.meme/download"}`.
> `https://3dit.meme/download` answered 404 (with and without a trailing
> slash): until you make it, the bar's Download and `docs/TESTERS.md` point
> at a page that is not there. No installer is on the storage yet; their
> addresses will be `https://downloads.3dit.meme/releases/<version>/<file>`.
> **Pushed** 2026-12-09: `main` = `origin` = `50cf8fb`
> (`50cf8fb81e2e1236711e0a26f3144fefc6a27520`; not `50cf83b`, a different
> commit). **CI** run 48222513456: success on `windows-latest` (job
> 148025994023) and `macos-15` (job 148025994437); the installer and draft
> release jobs skipped, as on every push. **Not read, by anyone**: Check
> now, the bar, Download, a pack's Get and the Report card in an installed
> app; the update check against the live `latest.json` from the app (only
> the file itself, with `curl`); `scripts/publish-downloads.mjs` beyond its
> tests' `--dry-run`, never a real run. No installer has been built from
> `50cf8fb` or later. **What changes for the person**: the update check
> asks `https://downloads.3dit.meme/latest.json`, nothing of GitHub's, at
> the same moments as before; Download opens `https://3dit.meme/download`
> (or a page under it that the file names); the Report card has no link at
> all, and a failed Send says again "The report could not be sent. Press
> Copy to keep it, and send it another way."; Get in the Library downloads
> from downloads.3dit.meme, and a library installed from GitHub still reads
> as installed. **What needs you**, none of it blocking the build: run
> `git worktree prune` in the repository from your own Terminal, outside
> the sandbox (stale `.git/worktrees` entries make git's gc fail after
> each commit); make
> `https://3dit.meme/download`, at exactly that address, linking the two
> installers; when the two repositories go private (from that day a push's
> runs cost minutes, private artifact storage has a quota, the session can
> no longer read CI through `api.github.com` without a sign-in, and
> `spyki-a/forge-assets` must stay up until your own older installs are
> replaced by a build at or after `aeaff11`; the agents' figures for the
> minutes and the quota are estimates, not measured, `docs/SECURITY.md`
> §17 (g)); whether the GitHub draft is still wanted (today it is the
> archive); a contact for "send it another way" (the Report card's failure
> and `docs/TESTERS.md`); the release-day order from beta.2 on (the
> publish script puts `latest.json` straight after the installers, so the
> download page must link the new files BEFORE the real run, beta.1 being
> exempt as no older app exists, or the script is split later); and, still
> open from before: whether `assets-v1` comes down; Workflow permissions
> read-only; the sticker pick; the privacy page's line (it should now name
> downloads.3dit.meme as the update check's address); 3dit.meme serving its
> own `wrangler.toml` and `README.md`; §16.143, the session's
> recommendation in force unless you say otherwise. **Next**, in order: the
> nine small fixes of `docs/PRODUCT.md` §7, approved 2026-12-09 and being
> built (2026-12-09, later: built and pushed, the block below); then the
> final installers put on your storage: a manual CI run
> at the commit after the nine (no tag yet), its two artifacts downloaded
> from your Terminal and put at `releases/0.1.0-beta.1/` by
> `scripts/publish-downloads.mjs`, dry run first, then for real (it also
> rewrites `latest.json`, which already names 0.1.0-beta.1, so nothing
> changes for anyone); then your one run of `docs/CHECKLIST.md` on both
> machines, from a download on the website or the two addresses; for each
> fix it needs, a new commit, a new manual run and the publish script
> again, which overwrites the same two addresses (the storage serves what
> is put), and you check the affected steps again on the new download;
> then, after a clean pass, your word for the tag `v0.1.0-beta.1` on the
> very commit you checked. The tag's run builds its own pair into the
> GitHub DRAFT, the archive, and that pair is NOT put on the storage, so
> what testers download stays byte for byte what you checked (the
> archive's two files are a second build of the same commit, not the same
> bytes; the session keeps the publish script's printed sha256 of the
> public pair). From beta.2 on, release day is R9's (tag first, then the
> publish script) unless you ask for this order again. (2026-12-09: this
> order is the session's decision of that day, not your words, written out
> once in `docs/PACKAGING.md`, "Off GitHub", "beta.1's installers"; until
> then this block called it not yet settled.) The R
> list, its estimates and the deadline, 25 December 2026, are unchanged.
>
> **2026-12-09: the nine built, checked and pushed.** Your words, as they
> stand, in order: (1) "ill go with your recommendation", to the session's
> question "Shall I build the nine?" (items 1 to 9 of `docs/PRODUCT.md` §7).
> (2) A quarter of an hour into the build: "can you hold thw work please we
> will continue in the morning?"; the session stopped the run at once, and
> nothing of that first start was committed. (3) In the morning: "can you
> start now good mornirng"; the run started again from `50cf8fb`. (4) While
> it worked, about the website: "or is  that possible to do here in thias
> chat it self ? the change of whole website?"; then, on your "design it
> fresh here and use the old background layout and add everything else on it
> ?" and "we will remove the orbit background here", a first draft was made
> beside the live site and deployed nowhere, and then "wait ill see the similar
> apps and ill give the layout theres lot of missing thing in the websites
> so give me sometime ill comeup with a direction": the website waits for
> your direction. **The build** (one workflow run of Opus agents, the
> session's design and its agents': three pieces, each built, read by two
> critics and fixed, then a whole review by two critics and its fixes), 13
> commits on `main`, `8614c95..9e3d294`; then the session's `25ca045` (the
> census, below), `a8aefdd` (the publish script's header comment only),
> `40479dc` and `e56fff9` (CI, below). Each item as the code at `e56fff9`
> has it:
> 1. **yt-dlp keeps itself fresh** (`8614c95`, `bc39f2f`, `9e3d294`,
>    `40479dc`; `src/main/ingest/fresh.ts` `createLinkTool`,
>    `src/shared/ingest/fresh.ts`, `src/main/ingest/binary.ts`). Only inside
>    the four link actions (a link's download job, its details, its
>    captions, its sound for Transcribe with Whisper; `src/main/ipc.ts`
>    hands each `linkTool`): the app's own copy fetched more than
>    `YTDLP_STALE_DAYS` (14) days ago, or with a `yt-dlp.json` that cannot
>    say when, is fetched again first, once a run, one try
>    (`STALE_REFRESH_RETRY`), and a refresh that fails leaves the copy there
>    was; a run that fails in yt-dlp itself (`YtDlpExitError`, a non-zero
>    exit, not one `looksOffline` reads as the network away) on a copy not
>    fetched this run fetches the newest once (the full `FETCH_RETRY`) and
>    runs again once only if the version differs. `FORGE_YTDLP`'s copy is
>    never refreshed; a copy on PATH is never written and never refreshed
>    for age, but a failure in yt-dlp on it fetches the app's own copy,
>    which `binary.ts` ranks above PATH, so the app runs its own from then
>    on. One refresh is in flight for all actions; an action that already
>    went through one in the same press does not fetch again when it fails.
>    A new copy is asked its
>    version BEFORE it replaces the working one (on Windows under a
>    `.download.exe` name), the rename is tried up to `RENAME_TRIES` (4)
>    times 250 ms apart on `EPERM`, `EBUSY` or `EACCES`, and a release whose
>    checksum equals the copy already there downloads nothing. The row's
>    words: "getting the newest yt-dlp", "yt-dlp failed, getting the newest
>    yt-dlp", "trying again with the newest yt-dlp", "downloading the newest
>    yt-dlp (~30MB)", beside the existing "checking the yt-dlp release" and
>    "waiting for yt-dlp to finish downloading". Nothing at launch, no timer.
>    The rules in full, in order: `docs/INGEST.md`, the note of 2026-12-09
>    under "yt-dlp is fetched on first use".
> 2. **The Director writes no call to action of its own** (`de76b36`,
>    `bc39f2f`): `DEFAULT_CTA` ("Shop now") is gone, `briefFor` keeps an
>    empty Call to action empty, the prompt sends no call-to-action line,
>    `validateSpine2` clears the line of every `cta`-role shot, the end card
>    is the product alone, and the box's placeholder reads "Leave empty for
>    none". `docs/LLM.md`, "Built — no call to action of its own".
> 3. **Add music puts the song on the timeline** (`a7f1614`, `11d7b96`,
>    `9e3d294`; the store's `addMusic`, `src/shared/edit/addMusic.ts`): with
>    no audio track holding a clip, the song goes where the store's own
>    `addAssetToTimeline` puts it, as one more undo step; otherwise it is
>    imported only, and a line under the button says why, only while that
>    is still true: "The song is in Upload, not on the timeline, as an
>    audio track already holds a clip. Drag it onto an audio track: the sync
>    uses the first clip there that has sound." or "The song is in Upload,
>    not on the timeline: there is no audio track to put it on. Add an audio
>    track in the timeline, then drag the song onto it."
> 4. **The Transitions drawer starts with the eight built-ins** (`0076064`;
>    `src/shared/transitions/builtIn.ts`): under **Built in**, `TRANSITIONS`
>    itself (the Trimmer's table, imported, never copied), with or without
>    the library; a drag onto a clip, or a click with a clip selected
>    (`setTransition` with no length: the transition's own default length,
>    one undo step); with none selected "Select a clip first, then click a
>    transition to apply it."; with no library transitions "More transitions
>    come with the asset library." in place of "Nothing here.".
> 5. **Strip flashes is hidden for 0.1** (`c8425bb`, `bf34748`):
>    `HIDDEN_TOOLS` (`['strip-flashes']`) in `shelf/tools.ts`; its panel,
>    `buildStrips`, `shared/automation/strips.ts` and their tests stay, and
>    a project holding its clips is untouched.
> 6. **3D props has no On/Off switch** (`b1f1640`): Frequency and Place
>    props show at once; the store field `propsEnabled`, saved nowhere, is
>    gone.
> 7. **Narration is last** (`3a2bea1`, `bf34748`), still **soon**, its tip
>    "Coming soon: give a topic; the edit is written and assembled for you"
>    on the home grid and in the folded strip.
> 8. **One line when a look's font comes with the library** (`6287217`,
>    `11d7b96`; `src/shared/captions/libraryFonts.ts`,
>    `LibraryFontLine.tsx`): "This look’s font comes with the asset library.
>    Until you get it, captions may use another font." under OUTPUT's Looks
>    (captions on) and on Best clips' Captions list, from the catalogue the
>    page already has, gone once the library is installed.
> 9. **Five lines made true** (`a5282d3`, `11d7b96`, `9e3d294`): the setup
>    card's "Graphics and effects are built in: nothing to download."; the
>    Depth / Parallax tile's line now "About 11 to 14 seconds a photo" and
>    Beat sync's "about 11 to 14 seconds per photo" (`docs/PARALLAX.md` §5,
>    measured on the development Mac; `docs/PRODUCT.md` §7 said "about
>    ten") and the first bake's
>    download of the depth model and, unless you have it already, the
>    subject finder; "Put behind the subject"'s three changed refusals
>    (`BAKE_DEPTH_FIRST`, `PHOTO_ONLY`, `TOO_FLAT`,
>    `src/shared/automation/sandwich.ts`); Grid split's line, its first two
>    sentences "One photo cut into pieces that arrive one after another, as
>    often as Cadence says, until the picture is whole. With a song whose
>    beats can be read, they land on the beat." `docs/TESTERS.md` lost **Strip flashes** and
>    "titles, " from "What works with nothing installed" and took the setup
>    line's new words (`tests/testersGuide.test.ts` holds each).
>
> **What the critics and the whole review changed** (each fix
> mutation-checked by its fixer): a new yt-dlp copy asked its version
> before the rename (it was after, so a release that would not start could
> replace a working copy); `looksOffline` read on the reported line only;
> `tests/ytdlpLinkWiring.test.ts` holding `ipc.ts`'s wiring; the no-end-card
> note true with no call to action; the `keep` flag; the stale refresh one
> try; a copy another action already refreshed run at once; the folded
> strip's Narration tip; the guide test reading `HIDDEN_TOOLS`; Add music's
> line only while true, and a failed import clearing it; the three refusals
> and Grid split's line; "may" in the font line; the rename tried again
> (a regression of the first-run path the version-first order made);
> "titles" out of `docs/TESTERS.md`'s list; Add music's lines naming Upload
> and the way out. **Declined**, each left to you or to after the beta: a
> prompt line "call to action: none"; healing a stale copy again within one
> long run; the Transitions tile's hint; the library's mask tiles applying
> on a click; merging the two "another font" sentences; "held" meaning a
> song with sound; the refusals' full stops; a census test requiring a row
> for every on-screen constant.
>
> **The session's check**, on the development Mac. At `9e3d294`, tree
> clean: `npm run typecheck` exit 0; `npx vitest run` to a file, `$?` read,
> exit 0, Test Files 507 passed | 6 skipped (513), Tests 8179 passed | 68
> skipped (8247) (+12 files and +172 tests on `aeaff11`'s); `npm run build`
> exit 0. On the harness page in the Browser pane (never the app): the
> first `__forgeCensus()` read ONE row missing, the folded strip's Narration
> tooltip, with the tooltip on screen: the app was right and the count was
> not (the home tile carries the same sentence in the empty project), fixed
> in `25ca045` and proved on the page both ways; at `25ca045`
> `__forgeCensus()` 1339 checked, 12 skipped, missing [] at 1100×680 (1345
> at `aeaff11`); `__forgeOverlapCheck()` on a fresh page, the size held for
> the run, "127 states read at 1100×680, 0 skipped: 0 overlaps, 0 covered,
> 0 cut off, 0 sideways", the same at 1440×900 and 1920×1080 (126 at
> `aeaff11`: `tool-strip-flashes` gone, `beat-sync-music-held` and
> `beat-sync-music-no-track` new); BestClips ok, TileFile ok with 77
> checked, Look ok ("15 of 15 cases pass"), CaptionLooks and Foldout ok.
> Looked at by eye at 1100×680: the home grid (18 tiles, Narration last
> with "soon", no Strip flashes), the Transitions drawer (BUILT IN and the
> eight tiles in two columns, the library line and a "Looked in" line under
> the packs), 3D props, Beat sync with the song held and with no audio
> track, Grid split, the Director's Call to action placeholder and OUTPUT
> with the looks open, each line read from the page. At `3d9f494` (with
> `25ca045`, `a8aefdd` and three docs commits): typecheck exit 0, the suite
> exit 0, 507 | 6 (513) files and 8182 | 68 (8250) tests, the build exit 0.
> **Pushed and CI**, three pushes, read through `api.github.com` (jobs and
> annotations; not the logs): `3d9f494`, run 48330871599, `windows-latest`
> FAILED (job 148398689438) in two cases of `tests/ytdlpBinary.test.ts`,
> "would not start" expected and "could not be fetched: spawn UNKNOWN"
> got, because on Windows Node throws from the spawn itself for a file that
> is not an executable; `macos-15` never ran (job 148398689991, not
> acquired by a runner). `40479dc` (`ytDlpVersion` answers null when the
> spawn throws), run 48334506938: `macos-15` success (job 148411686829),
> `windows-latest` FAILED (job 148411685937) on one line,
> `tests/ytdlpRefreshRename.test.ts:58` "Hook timed out in 10000ms" under
> the full suite's load. `e56fff9` (`vitest.config.ts`'s `hookTimeout` 120
> s, as `testTimeout`; no app or test code), run 48338954436: success on
> `windows-latest` (job 148427724280) and `macos-15` (job 148427724828);
> the installer and draft release jobs skipped. So `main` = `origin` =
> `e56fff9`. The session's suite at `40479dc`: 8183 passed | 68 skipped
> (8251), exit 0; typecheck exit 0 there and at `e56fff9`.
>
> **Not run, by anyone**: nothing of the nine in an installed app (no
> installer has been built since them; the manual run of 2026-12-08 is
> superseded); you have tried none of it. The yt-dlp refresh never fetched
> a real release (its tests use a stand-in fetch and
> `tests/fixtures/fake-yt-dlp.mjs`); the `.download.exe` start and the
> rename ran only on CI's Windows runner with the node stand-in, never on
> the Surface, never with Defender. No ad was made by a real model with the
> box empty; the guard clears only the `cta`-role shot, so a model can
> still write a call to action on another shot. The 11 to 14 seconds are a
> Mac measurement; Windows is not measured. Whether a system-installed face
> is drawn by the preview and by libass was not measured (the line says
> "may"). An old project with Strip flashes clips was not opened in an
> installed app. Every page figure above is the harness page's. The publish
> script has never run for real; no installer is on the storage.
>
> **What needs you**, none of it blocking: your choices from the agents'
> reports, one line each: the Transitions tile's hint ("Wipes and blends to
> drag onto a clip"; "Wipes and blends: drag onto a clip, or click with a
> clip selected" is one option); the library's mask tiles applying on a
> click too; Add music's "held" meaning a song the sync would read; the two
> "another font" sentences on a Clean track merged; "Put behind the
> subject"'s three new refusals ending alike (one has a full stop, two do
> not; of all five, one has and four do not); Beat sync's source line, still
> "no music yet — upload a song, then drag it onto an audio track"
> (`SourceLine.tsx`'s `NO_MUSIC`) though Add music now places a song;
> "waiting for yt-dlp to finish downloading" while nothing downloads; a
> copy "fetched this run" healing again within a long run; a prompt line
> "call to action: none" for an empty box; one sentence on the two-week
> refresh in `docs/TESTERS.md` (its words today are still true).
> `https://3dit.meme/download` at exactly that address (404 on 2026-12-09);
> your one run of `docs/CHECKLIST.md` on both machines; your word for the
> tag. **After the beta** (the agents'): "Looked in {root}" shows the asset
> folder's path on a fresh install's Transitions drawer; the census checks
> only row to source; Strip flashes back as "Flash accents" inside Beat
> sync; Narration; the depth bake measured on Windows. **Next**, in the
> session's order (`docs/PACKAGING.md`, "Off GitHub"): these docs, one more
> full suite, the push; a manual CI run at the pushed commit for the two
> installers, put on your storage with `scripts/publish-downloads.mjs`
> (dry run first) and read back; your download page; your one check-list
> run from a website download; after a clean pass, your word for the tag
> `v0.1.0-beta.1`. The R list, its estimates and the deadline, 25 December
> 2026, are unchanged.
>
> **2026-12-09, later: the installers of 0.1.0-beta.1 are on your
> storage.** After the docs of the nine, a manual CI run (48343341163, from
> your Terminal) at `e56fff9`, the commit that is green on both runners,
> built the two installers. GitHub cancelled the Mac installer job on the
> first attempt (no runner free: "The job was not acquired by Runner of
> type hosted even after multiple attempts"); `gh run rerun --failed` built
> it (job 148469312889; the Windows one is job 148456216934).
> `scripts/publish-downloads.mjs` then ran for real for the first time, dry
> run first: the dmg, the exe, `latest.json` last, exit 0. The session read
> back: `https://downloads.3dit.meme/releases/0.1.0-beta.1/3dit-0.1.0-beta.1-mac-arm64.dmg`,
> 200, 165,255,576 bytes, and `…/3dit-0.1.0-beta.1-windows-x64.exe`, 200,
> 159,002,137 bytes; each downloaded whole from its address and hashed,
> equal to the built file (the sha256 of each: `docs/PACKAGING.md`, "Off
> GitHub"); `latest.json` unchanged in its words. This supersedes "no
> installer is on the storage" and "the publish script has never run for
> real" in the block above. **Not done**: nobody has installed either file;
> no browser download was tried (the `.dmg` carries no Content-Type on the
> storage); `https://3dit.meme/download` does not exist (the website: a
> first draft was made in a folder beside the live site and shown to you;
> you said "wait ill see the similar apps and ill give the layout theres
> lot of missing thing in the websites so give me sometime ill comeup with
> a direction", so it waits for your direction; nothing of it is deployed).
> **Next**: your one run of `docs/CHECKLIST.md` on both machines, from the
> two addresses until the page exists; a fix means a new manual build put
> over the same addresses; after a clean pass, your word for the tag.
>
> **2026-12-09, evening: the website is live at `https://3dit.meme`, and
> the download page exists.** Your words: the layout from your three
> sketches the same day, then "perfect you can deploy it", and, asked
> about the recordings first, "ill record it later give me some time in
> the mean while can we deploy and do that rest of the work". The site is
> built outside this repository, in `~/3dit-marketing/site` (`launch` is
> the working draft, `note` the folder every deploy goes from; the old
> coming-soon site is whole in `backups/note-before-launch-2026-12-09`).
> Six pages: home, `/download`, `/pricing` (the beta free, v1 "Coming
> soon" with no word about a price), `/privacy`, `/terms`, the not-found
> page. First a preview at `https://launch.3dit-dlg.pages.dev`, read with
> `curl` and in the Browser pane (every page and asset 200, a missing
> address 404, the two functions answer, no console error), then
> production, read the same way on `3dit.meme`. `/download` links the two
> installers on your storage and shows their sizes and sha256;
> `latest.json` already names that page, so the app's **Download** button
> now opens a page that exists. **Known and left**: four recording frames
> on the home page are empty until you record them; the 3D carousel card
> is hidden until a Card ring is exported on a real machine (`[data-gate=
> "card-ring"]`); the welcome email still says "Coming soon" (your word
> needed); Cloudflare's visitor-counting script, switched on in your
> account, is refused by the site's own policy, which matches the privacy
> page's "no analytics"; the old `README.md` and `og.png` still answer
> from the network's cache for up to a week. **This supersedes** "the
> download page does not exist" wherever this file, `docs/CHECKLIST.md`
> and `docs/PRODUCT.md` said it. **The beta is public from today**: anyone
> can download both installers, and nobody has yet installed either.
> **Next**: your recordings; your one run of `docs/CHECKLIST.md` on both
> machines, now from `https://3dit.meme/download`; after a clean pass,
> your word for the tag.
>
> **2026-12-09, later the same evening: three changes to the live site,
> on your words.** (1) "ive tried the carausal card and exported it and
> it worked well and it was long back too ive tried with my own photos":
> the 3D carousel card and its lines are shown again (the gate above is
> open; `docs/PRODUCT.md` 4.19 carries your report). (2) "in the price
> page there is only download for mac no downlaod for win": the pricing
> page now has both buttons, Mac on the left and Windows on the right.
> (3) "yes i neeed the viditors numbers we need that for showing traction
> in the future": the site's policy header now lets Cloudflare Web
> Analytics load (`static.cloudflareinsights.com`), and the privacy page
> says so in place of "no analytics" (what it reports, that it stores
> nothing on the device; facts read from Cloudflare's documentation the
> same day). Seen on `3dit.meme` in the Browser pane: the counting script
> answers 200 and its report 204. On the beta being public before your
> check-list run: "yesh that s fine ive didnot posted anywhere so no
> issues". Still open: the recordings; the welcome email's "Coming soon"
> (closed the same night: "yes change the welcome email to say the beta
> is out"; the email a new address receives now says the free beta is
> out, with a Download button to `/download`, and its last line tells how
> to leave the list; only its words and subject changed, in
> `functions/api/notify.js` of the site; seen as a rendered page and by
> the function's answers on the live site, 405 to a GET and 400 to an
> address that is not one; no real address was signed up to try it).
>
> **2026-12-09, night: the live site checked for search engines and
> answer engines** ("can you please check the seo and aeo now?"). An
> audit by four readers, each checked by a second, gave the site as it
> stood 4 of 10 for search and 3 of 10 for answer engines: the pages
> themselves are sound, but the site is a day old, one other site links
> to it, and the web reads the name as "3D". Changed on the site the
> same night: the name is explained ("said like edit", not about 3D) on
> the home page and in its description and structured data; the download
> page's questions grew from eight to twelve; the Pages project's own
> address is marked not to be indexed. In your Search Console (you signed
> in; the session clicked): the sitemap submitted (5 pages found),
> indexing asked for all five pages, the broken entry of October removed.
> Bing and the other IndexNow engines were told of the five addresses.
> Yours still: a redirect from `www.3dit.meme` to the bare domain in
> Cloudflare, Bing Webmaster Tools, the Instagram bio, a listing or two.
> *(Later the same night, with you signed in and the session clicking:
> the redirect is a Cloudflare redirect rule, seen keeping the path and
> the query; Bing Webmaster Tools has the site, its sitemap and the five
> addresses; and on your "AI training if its thats we can do it do it
> please" the robots file says search, answer engines and training are
> all allowed. The Instagram bio and the listings are still yours.)*
>
> **2026-12-10: you installed both, and the tag `v0.1.0-beta.1` is
> pushed.** Your words: "it landed on both win and mac downloaded and but
> ive tried and did not recorded yet tho", then, on the tag, "actually we
> can tag that a s beta it was well so now on everything we will do it
> as. an update?". So the two installers on `https://3dit.meme/download`
> have been installed and tried by you on the Mac and on Windows. Which
> steps of `docs/CHECKLIST.md` you ran the session does not know, so no
> step of it is marked passed; nothing came back as different. **The
> tag**: annotated, on `e56fff9`, the commit both public installers were
> built from; `scripts/release-tag.mjs` exit 0; pushed. Its CI run,
> 48619559305: on the first attempt GitHub gave the `macos-15` test job
> no runner (cancelled, as on 2026-12-09; `windows-latest` green), so the
> installers and the draft were skipped; after `gh run rerun --failed`
> from your Terminal the second attempt was green throughout: `macos-15`
> job 149425899807, installer (`windows-latest`) job 149439549472,
> installer (`macos-15`, the one that checks the Mac signature) job
> 149439549518, draft release job 149444296386, ended 19:26 UTC. Read
> from your Terminal with `gh release view`: a DRAFT pre-release titled
> "3dit 0.1.0-beta.1" holding `3dit-0.1.0-beta.1-mac-arm64.dmg`,
> 165,256,281 bytes, and `3dit-0.1.0-beta.1-windows-x64.exe`, 158,997,816
> bytes; read without signing in, GitHub's public list of releases is
> still empty. **Those two files are not the ones you installed**: the
> same commit built a second time gives other bytes (the public pair is
> 165,255,576 and 159,002,137 bytes). The draft is the archive only: it
> is not published and its files are not put on your storage;
> `/download` and `latest.json` are as they were. **This supersedes**
> "nobody has installed either" and "no tag has been pushed" wherever
> this file, `docs/CHECKLIST.md`, `docs/PRODUCT.md` and
> `docs/PACKAGING.md` said them. **From now on a change to the app ships
> as an update**: 0.1.0-beta.2 next, by `docs/PACKAGING.md`'s release-day
> steps (the tag first, the installers from the tag's run, the download
> page linking the new files before `latest.json` changes). **Still
> yours**: the four screen recordings for the home page; anything from
> the check list that looked different, with its number.
>
> **2026-12-11/16: the first recording on the site, and the sticker packs
> held as Coming soon for 0.1.0-beta.2.** **2026-12-11**: you asked "the i
> want to know the next steps and a plan thats it i dont want to
> complicate it now". The session's plan, which you did not answer either
> way: your four screen clips go on the site the day each arrives; you use
> the installed app until about 2026-12-17 (Thu) and send what is wrong; one
> update, 0.1.0-beta.2, by about 2026-12-21 (Mon), fixes first; no app change
> from then to the launch on 2026-12-25 (Fri); after it, an update every week or
> two from `docs/PRODUCT.md` §7. Your Instagram access expires 2026-12-23
> (yours to renew). The first recording is live: your 3 min 51 s clip cut
> to 9.4 s, silent, 1600x1000, 397 KB, with a poster picture, as
> `demo-long-to-short` on the home page's "Long video to Shorts" card. The
> video in it is a third party's podcast; the session warned "someone else's
> video ... they could ask you to take it down", and you chose "we will use
> this one? right the reframing and everything looks as it is so". Deployed
> (preview, then production) and read back on `3dit.meme`: the pages 200,
> the clip's bytes equal to the file, the 9 media files untouched. On "can
> you remeove all the needs sections i guess we dont need it" the seven
> "Needs:" lines are off the home page's cards, read back live; the
> download page still says what each tool downloads. Three recordings are
> still yours: the Director, music sync, stickers (the stickers one waits,
> below). On 2026-12-12 another session of yours posted two Instagram
> reels saying the beta is out; not this session's work, noted because the
> beta is now announced there. **2026-12-16**: "can we disable the
> sticker pack in our app? for public i dont it go now", then, offered the removal of the files and the
> card, "no i want to do is why do we build a button and keep it
> desabled?", and on the downloads meanwhile "to be honest no body
> downloaded it so". So **nothing was deleted or moved**: the eleven
> archives are still on your storage, the public GitHub release
> `stickers-v1` on `spyki-a/forge-assets` still lists 11 files (read
> 2026-12-16), and **0.1.0-beta.1, the public version, still offers Get
> on all twelve packs**. The hold exists from the next version
> on. **Built** (`2e72e1b`, pushed 2026-12-16): the ten sticker packs and
> Meme sound effects stay in the pack list with a greyed button reading
> **Coming soon**, and main refuses to install one whoever asks; the asset
> library is never held. A pack already installed keeps Remove and is never
> offered Update. The switch is one file on your storage,
> `https://downloads.3dit.meme/packs/released.json`, read only after a
> press, kept in memory only; it answers 404 today, so every copy of the
> next version holds the eleven. The refresh no longer reads
> `manifest.json`. **Checked** on the Mac: typecheck exit 0; `npm test`
> exit 0, 512 files passed and 6 skipped, 8,222 tests passed and 68
> skipped; build exit 0; seven mutations of the session's own, each with
> one anchor match, each caught; the census state `packs-held` drawn (the
> button reads Coming soon and is disabled) and the whole census at
> 1324x882: missing none, 1,340 checked, 12 skipped. CI:
> run 49804181622 at `2e72e1b`, green on both runners on the first attempt (`windows-latest` job 153443811247, `macos-15` job 153443810795). **Not checked**: nothing was run in an installed
> app or in real Electron; the real request, its time limit and its cap
> were exercised only with stand-ins in tests; no file was ever put at the release
> address, so a real release has never been tried; Windows was not run by
> the session; whether Cloudflare's edge keeps an old 404 or 200 for a
> while after the file is put or deleted; the overlap census at three
> sizes was not re-run. **To switch them on later** (no new version): the
> file `{ "released": [ ...ids ] }` as `packs/released.json` in
> `3dit-downloads`, which the session can put there on your word;
> deleting it holds them again (`docs/ASSETS.md`, "Holding and releasing
> packs"). **Waits for the release of 0.1.0-beta.2, on your word**: the
> version bump, the tag, the installers, the download page and
> `latest.json`; the website's lines that offer the sticker packs (the
> home page's Stickers card and its structured data, the pricing page,
> `llms.txt`) change to "coming soon" that day, not before; the stickers
> recording waits too. **Later on 2026-12-16, the deadline is gone**:
> "now we have no deadline so we need work on the finetuning the exiting
> without adding the features, there are lot of thing in my head but you
> tell me what we need to do so". So the dates in the plan above
> (2026-12-17, 2026-12-21, the launch on 2026-12-25) no longer bind, and
> neither does "the deadline, 25 December 2026" wherever this file says
> it. The work from here is fine-tuning what exists, with no new
> features; the session started a read-only check of the whole app to say
> what needs doing, and its list is not written here yet.
>
> **2026-12-16, later: the detailed check, and Round 1 of the fine-tuning,
> built for 0.1.0-beta.2.** Your words: "now please check the in detail as i
> said it before but now we have no deadline so we need work on the
> finetuning the exiting without adding the features, there are lot of
> thing in my head but you tell me what we need to do so", then, after a
> hold, "hey lets do it now", and after the list was shown, "shall we begin
> now?". **The check**: a read-only audit of the whole app at `ec46270`,
> sixteen Opus agents (seven parts each audited and read a second time, a
> pass for what falls between them, one ranking). Its list is now
> `docs/POLISH.md`: nine rounds, fixes only, 136 items counted in the file
> (the ranker's own sentence says 132). **Round 1, "nothing is lost when
> opening, quitting or recovering"** (sixteen items; every agent on Opus):
> File > Open, Open Recent, Cmd/Ctrl+O, New Project's Start and Recover now
> ask the close question ("Save this project before closing?") when the
> project has changes, and Cancel leaves everything. A recovered project
> shows the unsaved dot. Discard and Don't Save delete the autosave copy, so
> the recovery bar does not come back. Quitting while an export or a
> download runs asks "An export or download is still running. Quit
> anyway?". On a Mac, Cmd+Q really quits after the question, and a window
> made again from the Dock asks again. The installed app runs one copy.
> Open Recent is kept between launches. After an interface crash, the card
> has a Save. A project from the other computer finds its Library sounds,
> props and transitions; the Depth tile now says the bake is kept on this computer, and Open says
> when depth layers were lost. Report a Problem keeps what you typed across
> Escape. Commit `a819484`, pushed to main 2026-12-16 (46 files, 4,618 lines
> added, 431 removed). **Checked** on the Mac: typecheck exit 0, build exit
> 0. The full suite did not come out clean on this machine, which ran about
> four times slower than earlier that day: two runs at full parallel passed
> 520 of 522 files (8,402 tests), the two failures a 300 s hook timeout in
> `tests/integration/salient.int.test.ts` and the wall-clock bound in
> `tests/bestClips.test.ts`, both in code this round does not touch, both
> passing alone (45 of 45); a third run with four workers passed 521 of 522
> files (8,409 tests, 68 skipped), the one failure the same wall-clock bound
> (1,817 ms against 1,500), which passed alone three more times. The agents'
> own full runs earlier that day were green (the last: 522 files, 8,410
> tests). A fourth run by the session later that night, on the same code
> with the machine quieter, was clean: 522 files, 8,410 tests passed, 68
> skipped, in 424 s. Twelve mutations of the session's own, each anchor counted, all
> caught. The census at 1324x882: missing none, 1,341 checked, 13 skipped.
> A crash forced in the test page: the inner card showed Try again and
> Save; Save reached the page's save (the test page's stand-in) and Try
> again brought the layout back. A real-Electron probe of the built app on macOS
> (a throwaway data folder, the native questions answered by script): one
> window, the recent list kept local only, the close question's Cancel,
> Save and Don't Save, a second close press during a slow Save, a window
> made again asking again, and quit really quitting; no page error. CI:
> run 49967459149 green on both runners at the first attempt
> (windows-latest job 154017298223, macos-15 job 154017298737), so the
> local failures were this machine's load. **Not checked**: nothing on Windows, nothing on the installed
> app on either machine; in real Electron not the busy question, not the
> single-instance lock or a second launch (packaged only), not a page that
> was really dirty, not a real crash of the page; the overlap check at three
> sizes was not run (the offline line was measured by hand at two sizes).
> **Not fixed**: on the other computer, titles, colour cards, adjustment
> layers, and emoji, Library stickers and Library titles this computer has
> not placed itself still come up offline (and
> Export refuses them) *(2026-12-22: Round 10 closes this for titles,
> colour cards, adjustment layers and emoji, `0d60f11`, not released)*, depth bakes are not carried over, a project of the
> development app is not found by the installed one, and a Library item from
> a pack not installed there stays offline; how an export writes its file
> is Round 2's. The known edges left on purpose are in `docs/POLISH.md`'s
> record of Round 1. **Built for 0.1.0-beta.2; nothing is released**: the
> public 0.1.0-beta.1 has none of this. **What needs you**: the new rows of
> `docs/CHECKLIST.md` (marked 2026-12-16) on an installed build once there
> is one; and your word before any release. On 2026-12-17 you asked "after
> thsi round 2?" and the session said yes: Round 2 (exports you can trust)
> is next, and its read-only plan run was started that night. *(2026-12-17:
> those words were said on 2026-12-16; see the next block.)*
>
> **2026-12-17: Round 2 of the fine-tuning, exports you can trust, built
> for 0.1.0-beta.2.** Your words, on 2026-12-16 after Round 1 was shown:
> "after thsi round 2?", and the session said yes; then "can you save
> anything imp i need to compact this sessions?", and on 2026-12-17, after
> the plan was reported, "thank you nana". The standing direction is still
> yours of 2026-12-16 ("now please check the in detail ... without adding
> the features"). **Round 2** has seventeen items (`docs/POLISH.md`). A
> read-only plan run of five Opus agents found all seventeen real, 2.4 only
> partly. A build run of eight Opus agents built them; its four reviewers
> found six things to fix, and all six were fixed. What you will notice: a
> GIF no longer fails the export, it comes in as a still of its first
> picture. An export over an existing file
> writes a `.part` file beside it and replaces the old file only when it
> ended well, so a cancel, a failure or a quit leaves the old file as it
> was; when Windows will not let the old file go, the new one is kept as
> "Name (new).ext". Each export prepares its own cards and captions, so a
> second export no longer spoils the first, and they are removed when it
> ends. The Exports list shows "Preparing" with a count and an X before the
> bar, a waiting export has its X, and a row shows its percentage, not
> "1.23x". The name the save dialog suggests is the name written (no
> doubled "-9x16"), and follows the Windows filename rules. "+ Save
> current" opens a name field. Closed, EXPORT's header says "marks only"
> when the marks cut the export. A saved setting that will put bars on
> clips says so. A failure says what to do, or "The video engine could not
> finish this export. Try again. If it fails again, send a report with
> Help > Report a Problem."; a Windows edit too long to start says "This
> edit has too many pieces for Windows to export in one go. Export it in
> parts, using Mark in and Mark out." Steady's export no longer puts a
> folder name in the filter. Commit `76db1bc`, pushed to main 2026-12-17
> (58 files, 3,278 lines added, 249 removed). **Checked** on the Mac:
> typecheck exit 0, build exit 0, the full suite written to a file with
> nothing else running, exit 0: 532 files passed, 6 skipped; 8,504 tests
> passed, 69 skipped, in 238.7 s. 35 mutations of the session's own, each
> anchor counted: all caught, one only after a fix (the bars note shown for
> the plain Export at the edit's own shape was not caught at first, because
> the test's clip filled the frame anyway; the session added the missing
> case). The census at 1324x882: missing none, 1,350 checked, 13 skipped.
> The overlap check, each size on a fresh page: 128 states at 1100x680,
> 1440x900 and 1920x1080, 0 overlaps, 0 covered, 0 cut off, 0 sideways. A
> first pass that ran the three sizes in one page reported a toast over
> the Export button at 1100 wide; it was not the app (the same state is
> clean on a fresh page, on this code and on `01024a1`), it was the sizes
> sharing one page. A real-Electron probe of the built app (Electron
> 44.12.1, a throwaway data folder, the save dialog answered by script, run
> twice, no errors): the refusals of render:start, the old file untouched
> after a cancel and after a failure, a finished export replacing it with
> no `.part` left, a second export to the same name refused, a waiting
> export cancelled with its X, the Preparing row's words and X, a GIF's
> first picture held, "+ Save current", and a log with no `spawnargs` and
> not the probe's folder name. CI: run 50039346493 at `76db1bc`, green on both
> runners, every step (the jobs' logs need a sign-in, so the runners' test
> totals were not read). On windows-latest, with the 2018 ffmpeg, that
> proves the GIF route, the `.part` file and the "(new)" name for a file
> held open (by a hidden PowerShell process), and Steady run from a folder
> with Cyrillic and Greek letters. Of the four Windows notes the tests
> print, only one reached the run's annotations (GitHub keeps ten notices
> per step, and the suite's own readings already use nearly all of them):
> **a look (`lut3d`) by its full path under a folder with non-Latin letters
> cannot be opened on the Windows build**. Not fixed at `76db1bc`: under a
> Windows account whose name has such letters, a look is expected to fail
> the export, as it does in 0.1.0-beta.1, and burned-in captions (`ass=`)
> are not known yet. The follow-up has begun: a tests-only commit
> (`1579a11`, pushed 2026-12-17, no change to the app) runs every kind of
> export under such a folder on both runners and reports the Windows
> readings in one line. **Its readings** (run 50044481872, the Windows job
> green): with everything under such a folder, a plain export, a photo,
> drawn captions and Steady work; **a look fails** ("No such file or
> directory") and **captions burned in by libass fail** ("Invalid
> argument"). By hand, the caption file and the look both open when they
> are named relative to a working folder, so that is the fix. The fonts
> folder does not open either way there (libass chose Arial, not the face
> in the folder), so after the fix those captions would still come out in
> a plain face; a Windows short path is the idea to measure next. **The
> fix is NOT built**: you said to hold on 2026-12-17 ("can you hold that im
> going to work we will do it there?"). The same run's Mac job is RED on
> one test that has nothing to do with this: `soundDesign.int` makes its
> riser from random noise with no fixed seed, so its peak changes on every
> run (measured here: -0.4 to -1.5 dB against the test's -0.5 line; about
> one seed in twelve fails). Its fix is a fixed seed, also not built. So
> main's last CI run is red on the Mac until that goes in. *(2026-12-17,
> later: you came back and said "im back, go ahead with the fixes". Three
> commits followed, all pushed to main. `bbe8109` (tests only) gives the
> sound test's noise a fixed seed. `8583167`: under a Windows account whose
> name has letters outside the system's code page, an export with a look
> or with captions burned in by libass now finishes, with the look and the
> captions in the picture. `5be5313`: those captions keep their own font
> there, not a fallback face. How each was proven. CI run 50057225465 at
> `bbe8109` is green on both runners. CI run 50069442597 at `8583167` has
> the Windows job green; its reading line gives "ok" for every export under
> such a folder (plain, a photo, drawn captions, a look, a look outside the
> app's folder, captions by libass, Steady, Steady with a look and libass
> captions). The same run's Mac job did not run: GitHub had no Mac runner
> free, so the run shows as failed for that reason only, nothing of the
> app's. CI run 50082322695 at `5be5313` is green on both runners, every
> step. On Windows, captions with the fonts folder under such letters drew
> exactly what they draw from a plain folder (0 differing pixels), and that
> was asserted, not skipped. It is also the first run in which the Mac job
> ran with the fix in the tree. On the Mac the session ran the typecheck,
> the full suite, the build and its own mutations (26, then 31, all
> caught), and for `8583167` the real app with its data folder under such a
> name: five exports finished, the look and the captions seen in the
> frames. Not checked: a real Windows account with such a name, and the
> installed app. Known edges: on a disk that keeps no short names (Windows
> turns them on for the system drive by default; a profile moved to another
> drive, or a machine where an administrator turned them off, has none),
> the captions still come out in the fallback face, and the app's log says
> so in one line. Before such an export starts, the app waits for Windows'
> answer for at most five seconds, so a cancel in that moment is answered
> when it ends. The sound test's seed is fixed and CI is green
> again on both runners. All of it is built for 0.1.0-beta.2; nothing is
> released, and the public 0.1.0-beta.1 has none of it.)* **Not
> checked**: nothing
> run on Windows by the session; nothing on the installed app; a quit in
> the middle of an export in real Electron; a file held open by a real
> player or by Defender; what each save dialog does with a name typed
> without an extension; a real edit of about 400 cuts on Windows.
> **Known edges you can meet**: a `.part` file can be left beside an
> export after a quit cut short, or when Windows will not delete it at
> that moment (delete it by hand; the app never sweeps your export folder);
> exporting straight to a network share (`\\NAS\share\x.mp4`) worked in
> 0.1.0-beta.1 and is refused from 0.1.0-beta.2 with the network-share
> sentence (map the share to a drive letter); a stop with the X is not
> instant, the card or picture being drawn is finished first. The rest are
> in `docs/POLISH.md`'s record of Round 2. **Built for 0.1.0-beta.2;
> nothing is released**: the public 0.1.0-beta.1 has none of this. **What
> needs you**: the new rows of `docs/CHECKLIST.md` (marked 2026-12-17) on
> an installed build once there is one; and your word before any release.
> After the non-Latin follow-up, Round 3 (undo and the keyboard) is next on
> the list; say so if you want another order. *(2026-12-17, later: the
> follow-up is built, see above, and you said "go ahead with round 3 after
> this". So Round 3 is next; nothing of it is built yet.)* *(2026-12-17,
> later still: Round 3 is now built, see the next block.)*
>
> **2026-12-17, later: Round 3 of the fine-tuning, undo and the keyboard,
> built for 0.1.0-beta.2.** Your words: "go ahead with round 3 after this".
> What you will notice:
>
> - A drag of a slider, a colour well or a curve point is one undo step, so
>   one Cmd/Ctrl+Z takes back the whole drag.
> - After clicking a slider, Space, S and the arrows work again (to move a
>   slider with the arrows, Tab to it). A held right or left arrow keeps
>   moving the playhead.
> - In a text box, Undo and a capital Z are the text's, and Cmd/Ctrl+D does
>   nothing: no timeline edit is undone, no zoom, no copy of a clip.
> - The colour card's slider and a title's box no longer fight your typing
>   or your drag: nothing snaps back, no letter is lost.
> - Build from one photo is one undo step, and Stop leaves nothing half
>   built.
> - Option+X clears the marks on the Mac.
>
> Commit `eff991d`, pushed to main 2026-12-17. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (8,663 tests passed, 69
> skipped); 102 planted bugs: after four new tests, all caught but one with
> no visible effect;
> real clicks and keys in the session's test page. CI for `eff991d`: the Mac
> green, Windows red on two cases of one new test that named files with
> Windows' backslashes (the test's fault, not the app's); fixed in
> `36ae75e`, green on both. **Not checked by the session**: nothing in real
> Electron or on Windows, no real held key, no input method in a title
> line, not the installed app. **You tried six things** in the development
> app on the Mac (Undo, a capital Z and Cmd+D in a text box; one paste; held
> arrows and a held nudge; a slider drag and Space after it): "all six
> worked fine". **Waits on you**: the new rows 24b to
> 24r, 29h to 29l, 35e and 35f of `docs/CHECKLIST.md`. The detail is in
> `docs/POLISH.md`'s record of Round 3. **Built for 0.1.0-beta.2; nothing
> is released**: the public 0.1.0-beta.1 has none of this. Round 4 (the
> timeline does what you drag) is next, on your word of 2026-12-17: "go
> ahead with round 4 after this". Nothing of it is built yet. *(2026-12-18:
> Round 4 is now built, see the next block.)*
>
> **2026-12-18: Round 4 of the fine-tuning, the timeline does what you
> drag, built for 0.1.0-beta.2.** Your words: "go ahead with round 4 after
> this" (2026-12-17), and on 2026-12-18 "good morning  im back, continue
> with round 4". What a person will notice:
>
> - A photo can be dragged out as long as you like.
> - A dragged edge, the Duration slider or a nudge stops at the next clip
>   on the track.
> - A transition added by hand no longer shifts the track when the clip
>   before can play longer: that clip plays a little longer instead.
> - Mute wins over a volume line, in the preview and the export.
> - Split here cuts where you right-click, and the playhead stays put.
> - Play at the end starts again from the start (or the in mark).
> - With several clips selected, the Trimmer says which one it changes,
>   and the transport's bin removes them all.
> - A project saved with no name takes the file's name.
> - An exported clip with opacity keys fades as the preview shows it.
>
> Commit `f6a44ed`, pushed to main 2026-12-18. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (8,830 tests passed, 69
> skipped); 71 planted bugs of the session's own, all caught; real clicks
> and keys in the session's test page. CI for `f6a44ed`: green on Windows and
> the Mac, at the first attempt. **Not checked**: nothing in real Electron, on Windows or
> on the installed app; no sound heard by ear. **Waits on you**: the new
> rows 11o, 15e to 15i, 16a to 16s, 17a to 17f, 19h, 19i, 24s to 24u, 29m
> to 29o, 32a and 32b of `docs/CHECKLIST.md`. **Two choices are the
> session's**, and you can still have either the other way: Mute wins over
> a volume line, and a transition added by hand no longer shifts the track.
> The detail is in `docs/POLISH.md`'s record of Round 4. **Built for
> 0.1.0-beta.2; nothing is released**: the public 0.1.0-beta.1 has none of
> this. Round 5 (captions and text) is next, and waits on your word.
> *(2026-12-18, later: Round 5 is now built, see the next block.)*
>
> **2026-12-18, later: Round 5 of the fine-tuning, captions and text match
> the export, built for 0.1.0-beta.2.** Your words: "go ahead with round
> 5". What a person will notice:
>
> - Burned-in captions in the library's fonts are as tall as in the preview
>   (measured on the Mac only; without the library, Clean is still a little
>   smaller).
> - Captions keep time on a clip you sped up or slowed.
> - A freeze frame shows no captions (no button makes one today).
> - A line a trim cuts shows the same words in the preview and the export.
> - The library's fonts show without a restart.
> - + Colour after + Text goes under the words.
> - A selected text card shows its styled words.
> - A Library header or footer placed on 9:16 sits at its edge.
> - Kinetic's None works, and the font picker has the default face and
>   says where more fonts come from.
>
> At the true size, a long caption line burned in jumped between one and
> two rows as its words lit; the build found it by measuring. It was
> fixed before the commit: each line's rows are now decided once, by the
> preview's own rule.
>
> Commit `5af282f`, pushed to main 2026-12-18. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (8,992 tests passed, 69
> skipped); 50 planted bugs of the session's own, 49 caught and the other
> unable to change anything. Real clicks in the session's test page. CI for `5af282f`: run 50367301389 was green on windows-latest and on macos-15 at the first attempt.
> **Not checked**: nothing in real Electron, on Windows by hand or on the
> installed app; no export watched by eye; a library install with no
> restart. **Waits on you**: the new rows
> 24v to 24y, 26b to 26i, 28b, 29p to 29v and 30c of `docs/CHECKLIST.md`,
> and the new words in row 29. **Three choices are the session's**, and you
> can still have any of them the other way. The colour card stays solid
> black under the words; a freeze frame shows no captions; and the note
> says "The export takes longer than with burned-in captions." Your wish of
> the same day for more flagging (errors, wrong formats, warnings) and a
> "whats new" section is noted for later, not part of this round. The
> detail is in `docs/POLISH.md`'s record of Round 5. **Built for
> 0.1.0-beta.2; nothing is released**: the public 0.1.0-beta.1 has none of
> this. Releasing 0.1.0-beta.2 also waits on your word.
> Round 6 (getting media in) is next. Your words of the same day: "go ahead
> with round 6 after this". It is under way, and nothing of it is built yet.
> *(2026-12-18, later still: Round 6 is now built, see the next block.)*
>
> **2026-12-18, later still: Round 6 of the fine-tuning, getting media in,
> built for 0.1.0-beta.2.** Your words: "go ahead with round 6 after
> this". While it was being built you said "hey can you hold the work will
> continue in few? pleaseeeeeee", and it was stopped at once, with nothing
> lost; then "im back, continue with round 6", and it went on from where
> it stopped. What a person will notice:
>
> - iPhone HEIC photos import on the Mac. On Windows they say one plain
>   sentence: save them as JPEG first.
> - A failed import is one notice, not one per file.
> - A big drop says "Importing N files…" under the Upload button.
> - A video the preview cannot show says so on the clip and on its
>   thumbnail ("No preview").
> - A refused link says why (a bot check, an age gate, a sign-in, too many
>   requests).
> - A second download of a link keeps its title. Full download keeps the
>   link's words, and the video lands with them.
> - The Clip download line follows its download: on the timeline, failed
>   with its reason, or stopped.
> - Get transcript, the Transcript panel's Transcribe and Best clips'
>   Analyse each have a Stop.
> - No Transcribe on a photo or a silent clip.
> - The Instrumental and Vocal notice no longer names Demucs.
>
> Commit `8c483ec`, pushed to main 2026-12-18. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (9,157 tests passed, 70
> skipped); 63 planted bugs of the session's own, all caught; the session
> ran a real HEIC conversion from your Terminal, and the picture came out
> upright; real clicks in the session's test page. CI: run 50412256429 (the commit 8c483ec) and run 50414269410 (the tests-only commit a4140c0) were green on windows-latest and on macos-15, each at the first attempt.
> **Not checked**: nothing in real Electron, on Windows by hand or on the
> installed app; no real iPhone photo; no real refused link. **Waits on
> you**: the new rows 11p to 11t, 16t, 26j, 26k, 30d to 30l and 31a of
> `docs/CHECKLIST.md`, the corrected words in 30a and the note in 34b.
> **Five choices are the session's**, and you can still have any of them
> the other way:
>
> - A video the preview cannot show gets a card and a badge, no pop-up,
>   and nothing about the export.
> - The new Stops stop the waiting, not the work behind it.
> - Full download with the words shown keeps them and lands with them.
> - Notices still stay until you close them.
> - HEIC converts on a Mac with the Mac's own tool; Windows says one
>   sentence.
>
> The detail is in `docs/POLISH.md`'s record of Round 6. **Built for
> 0.1.0-beta.2; nothing is released**: the public 0.1.0-beta.1 has none of
> this. Releasing 0.1.0-beta.2 also waits on your word.
> Round 7 (the automatic makers) is next. Your words of the same day: "go ahead with round 7 after this please". It is under way, and nothing of it is built yet.
> *(2026-12-19: Round 7 is now built, see the next block.)*
>
> **2026-12-19: Round 7 of the fine-tuning, the automatic makers, built
> for 0.1.0-beta.2.** Your words: "go ahead with round 7 after this
> please". What a person will notice:
>
> - A reel no longer slides off the beat when your own clips are under
>   the song: it goes on the next free track, never a hidden one, and
>   says which.
> - One maker at a time: the others say "Wait for … to finish".
> - Direct, Find graphics and Follow the subject each have a Stop.
> - With one model loaded and none chosen, the app uses it.
> - With more than twelve pictures and no model, the Director spreads its
>   twelve over the whole set.
> - The line under Recipe says what Auto will pick.
> - The result says when the ad is shorter than you asked.
> - Depth is baked only for the photos used, and says one line when it
>   cannot.
> - Clearer words on the Depth tile, 3D props, Grid split and in
>   Settings > Model servers.
> - The Model box saves when you leave it.
> - The "Follow:" row is gone.
>
> Commit `4577b36`, pushed to main 2026-12-19. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (9,322 tests passed,
> 70 skipped). 30 planted bugs of the session's own: 29 caught, and the
> other unable to change anything. Real clicks in the session's test
> page. CI run 50437746358 for `4577b36` went green at the first attempt on both runners, windows-latest and macos-15.
> **Not checked**: nothing in real Electron, on Windows by hand or on the
> installed app; no real model server; no Stop pressed against a slow
> model. **Waits on you**: the new rows 14a, 15j, 27a, 29w to 29y, 31b,
> 31c and 32c to 32g of `docs/CHECKLIST.md`, and the new words in 12, 15,
> 15a, 29a, 29l and 31. **Eight choices are the session's**, and you can
> still have any of them the other way:
>
> - A reel goes on a free track above your clips, not refused.
> - One model loaded and none chosen: the app uses it and saves it.
> - The new Stops stop the waiting and place nothing.
> - The Depth tile gets words only, no new button.
> - More than twelve photos and no model: twelve spread over the set.
> - Never a reel on a hidden track.
> - The length words only when the ad is really shorter.
> - Find graphics stopped in a clip card reads "stopped".
>
> The detail is in `docs/POLISH.md`'s record of Round 7. **Built for
> 0.1.0-beta.2; nothing is released**: the public 0.1.0-beta.1 has none of
> this. Releasing 0.1.0-beta.2 also waits on your word. On 2026-12-18 you
> decided the reframe that follows whoever speaks is the next thing after
> the fine-tuning and the beta update: "no
> just save it for later after the fine tuning and beta release this is
> the next thing". Nothing of it is started.
> Round 8 (the Library, the window and the app's folder) is next. Your words of the same day: "go ahead with the round 8 please". It is under way, and nothing of it is built yet.
> *(2026-12-19, later: Round 8 is now built, see the next block.)*
>
> **2026-12-19, later: Round 8 of the fine-tuning, the Library, the window
> and the app's folder, built for 0.1.0-beta.2.** Your words: "go ahead
> with the round 8 please". What a person will notice:
>
> - A sticker or prop dropped on the picture lands whole and centred, no
>   longer cropped to fill the frame. *(2026-12-21: and smaller, at 40%
>   with its box showing, since Round 9, on your answer.)*
> - Dropping the same sticker again adds no new item to Upload, and an
>   emoji there is named by its character, not a code.
> - One sound at a time in the Library; a second click stops it.
> - A search with no matches says so ("No matches for …"), with no folder
>   path.
> - The eleven "Coming soon" packs are one row.
> - Remove asks first: "Keep it" or "Remove it".
> - A failed pack download says which pack and what to do, and a stalled
>   one ends after a minute.
> - On a small Windows laptop the window is cut to fit above the taskbar
>   (not yet seen on one: row 9b).
> - After a crash the window opens again by itself and offers your
>   unsaved work back.
> - A quiet clean-up at launch removes three kinds of old file the app
>   rebuilds by itself. Your downloads, split songs, cards and voice-overs
>   are never touched, so the folder still grows from those.
> - The header's clock and the View menu's Toggle Developer Tools are
>   gone from the installed app (only the menu item: the tools are not
>   locked).
> - Settings > Updates' button reads "Checking…" while it checks.
>
> Commit `3b8b1b6`, pushed to main 2026-12-19. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (9,427 tests passed,
> 70 skipped); 66 planted bugs of the session's own, all caught (one only
> after a test the session added). A real-Electron probe from your Terminal: the clean-up on real files, and
> a crash and the window opening again, in full screen too. Real clicks
> in the session's test page. CI run 50562592832 for `3b8b1b6` went green at the first attempt on both runners, windows-latest and macos-15.
> **Not checked**: nothing on the installed app or on Windows by hand; no
> real sticker drag; no real failed download. **Waits on you**: the new
> rows 9b to 9d, 27b, 28c to 28j, 34d, 35g and 35h of
> `docs/CHECKLIST.md`, and the corrected words in 15b, 23, 28 and 28a.
> **Ten choices are the session's**, and you can still have any of them
> the other way:
>
> - A dropped sticker lands at its own size, not a smaller one.
>   *(2026-12-21: smaller now, see Round 9.)*
> - The Library still opens on Stickers.
> - The held packs fold into one "Coming soon" row.
> - The clean-up takes only files the app rebuilds, after 30 days unused.
> - After a crash the window opens again by itself, once a minute at
>   most.
> - It leaves full screen first.
> - The clean-up leaves a HEIC conversion's leftover, and a linked folder.
> - The pack list stays open after an install.
> - The timeline's fade grips are unchanged on touch.
> - Nothing retries a failed download or a failed Library scan by itself.
>
> **One question waits on you**: do you want stickers to land smaller,
> and roughly how big? *(2026-12-21: you answered: "your question land
> smaller ( visible resizing box)". Built in Round 9, `eac881c`.)*
>
> The Library still opens on Stickers because you are hand-picking the
> stickers, and the packs stay "Coming soon" until you say. The detail is
> in `docs/POLISH.md`'s record of Round 8. **Built for 0.1.0-beta.2;
> nothing is released**: the public 0.1.0-beta.1 has none of this.
> Releasing 0.1.0-beta.2 also waits on your word. Your words of the same
> day: "after this please hold the work for the round 9 ill do the
> sticker pack ready by morning".
> Round 9 is next. It is on hold on your word, and nothing of it is started.
> *(2026-12-21: Round 9 is now built, `eac881c`, see the next block.)*
>
> **2026-12-21: Round 9 of the fine-tuning, smooth playback and honest
> previews, built for 0.1.0-beta.2.** Your words: "hey hi how are you?
> your question land smaller ( visible resizing box) the packs are not in
> yet im jsut being lazy ill do it now lets continue the round 9". This was
> the LAST round of the fine-tuning list: all nine are built, and none is
> released. What a person will notice:
>
> - A long edit should play smoothly. In the session's test page a 300-clip edit
>   went from about 20 frames a second to about 55. That is the test page's
>   number, with small files, not the installed app's.
> - The app keeps fewer video and sound players open on a long edit.
> - A voice is heard in the preview: at once while it plays, or at the next
>   Play. Phone call and Radio match the export by the numbers.
> - Chipmunk, Bright, Deep and Monster have the right pitch, with a rougher
>   edge than the export. The menu says "Pitch sounds cleaner in the
>   export". The export itself has not changed.
> - Part of a link, and Clip it from a link, show a moving bar and
>   "cutting".
> - A sticker dropped from the Library lands at 40%, with its resizing box
>   showing. To make it bigger, pull a corner.
> - Three sound faults in the preview are gone. A clip brought back by Undo
>   no longer plays at full volume. A clip dragged to another track follows
>   the new track's mute. A quiet clip no longer starts with a short loud
>   moment.
>
> Commit `eac881c`, pushed to main 2026-12-21. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (9,522 tests passed, 70
> skipped); 56 planted bugs of the session's own, all caught; playback, the
> voices, the sticker's box and the cut's row in the session's test page.
> CI run 50969703063 for eac881c is green on both machines, windows-latest and macos-15. No job failed and no failure annotation was written. The Windows job carries its three usual readings and one new one, the cut's progress: in all eight test cuts, from a file and over http, one progress figure arrived between 0 and 1. So ffmpeg's progress does come through yt-dlp.exe on Windows.
> Those test cuts are 1 and 2 seconds long: nobody has seen a long cut's
> bar on Windows.
> **Not checked**: nothing on the installed app or on Windows by hand;
> nobody has listened to the voices; no real link, no real sticker drag, no
> 4K files. **Waits on you**: the new rows 17g to 17l, 28k, 28l, 29z, 30m,
> 30n, 34e to 34g, 35i and 35j of `docs/CHECKLIST.md`, and the corrected
> 28c. **These choices are the session's**, and you can still have any of
> them the other way:
>
> - The sticker's size, 40%: you asked for smaller and gave no size.
> - The four pitch voices' quicker method, with its rougher edge.
> - The players kept open: the 48 nearest videos and the 24 nearest sounds.
>
> **Not built, for later**: above all the Windows long-timeline fix. A very
> long edit on Windows still says to export it in parts. The sticker packs
> stay "Coming soon" until your picks are in and you say. The detail is in
> `docs/POLISH.md`'s record of Round 9. **Built for 0.1.0-beta.2; nothing is
> released**: the public 0.1.0-beta.1 has none of this.
>
> The fine-tuning list is done. Releasing 0.1.0-beta.2 waits on your word.
> *(2026-12-22: the list then got a Round 10, and it is built, `0d60f11`:
> see the next block. The release still waits on your word.)*
> *(2026-12-21, later: you asked for a plan for a Round 10: "thank you, can
> you plan for the round 10 please?" It is planned and not started: 22 fixes
> from what the nine rounds found and left, about 7 days, in
> `docs/POLISH.md`'s Round 10. Building it waits on your word.)*
> *(2026-12-22: you gave the word, and Round 10 is built, `0d60f11`.)*
>
> **2026-12-22: Round 10 of the fine-tuning, the leftovers, built for
> 0.1.0-beta.2.** Your words: "thank you, can you plan for the round 10
> please?", then "go ahead with round 10 , after the round 10 is ther 11 ?
> or update release?", and during the checks "one thing i want it before
> the update is in the UI section please after this work let me know we
> will discuss". The round is what the nine rounds found and left: 22
> fixes, all built, none released. What a person will notice:
>
> - The big one: a project made on one of your computers opens on the
>   other with its titles, colour cards, adjustment layers, built-in looks
>   and emoji, and a copy made with Save As shows its own title. This is
>   tested on both systems, not yet carried between your two machines.
> - An emoji stays whole when the shape changes.
> - A sticker lands where you drop it on the picture, and from Upload at
>   the same small size.
> - The first drop of a sticker is one Undo, and so is a Clippings
>   headline.
> - A project opens stopped, not playing.
> - Dropping the same files twice gives one of each.
> - Photos dropped on the timeline stand side by side.
> - Work that lands while you save is in the file.
> - A graphic's sound goes with it, and moves with it.
> - Relink brings the picture back at once.
> - The text card's box stays on its words.
> - Stop in Beat sync and One photo stops at once.
>
> Three on-screen words changed: a quick split's file ends
> "(instrumental, quick split)" or "(vocals, quick split)", and its row says
> "separating".
>
> Commit `0d60f11`, pushed to main 2026-12-22. **Checked** on the Mac:
> typecheck and build exit 0; the full suite exit 0 (9,733 tests passed, 70
> skipped); 37 planted bugs of the session's own, 36 caught and the other
> harmless; 14 of the items seen fixed in the session's test page; and a
> real-Electron probe that opened a project saved in a Windows app folder
> with nothing offline.
> CI run 51096072231 for 0d60f11 is green on both machines. The Windows job passed at the first attempt. The Mac job did not start at the first attempt: GitHub had no free Mac machine ('The job was not acquired by Runner of type hosted even after multiple attempts'), so the session asked for that job again and it passed at the second attempt. On Windows a project with 60 different titles and colour cards at 1920x1080 opened in 819 ms the first time and 22 ms the second.
> **Not checked, and waits on you**: the installed app, Windows by hand, and
> a real project carried between your two machines. The new rows of
> `docs/CHECKLIST.md` are 11u, 16u to 16x, 19j to 19l, 24z to 24zc, 26l, 28m
> to 28r, 29za, 30o and 34h to 34n, with corrected words in 28c, 34 and 34a.
> **Two choices are the session's**, and you can still have either of them
> the other way:
>
> - Titles and colour cards are drawn again at the first open of an old
>   project (`REDRAW_PRESENT_CARDS` switches that off alone).
> - A save that ends with work still unsaved says nothing; press Save again.
>
> **Not built, for later**: above all the Windows long-edit fix, and three
> changes that need your yes (messages that close by themselves; Speed,
> Voice and Look on every selected clip; a box that hugs the sticker). The
> sticker packs stay "Coming soon" until your picks are in and you say. The
> detail is in `docs/POLISH.md`'s record of Round 10. **Built for
> 0.1.0-beta.2; nothing is released**: the public 0.1.0-beta.1 has none of
> this.
>
> You have one thing in the UI you want before the update: we talk about it next.
> No Round 11 is planned. Releasing 0.1.0-beta.2 waits on your word.
> *(2026-12-23: we talked about it, and it became UI Round 1, the next
> block.)*
>
> **2026-12-23/24: UI Round 1 (built for 0.1.0-beta.2, not released).** Your
> list of 2026-12-23 was about the tiles on the left: cards to see and choose
> from, where there was only one button. In your words, for the Text tile:
> "im imagining like font cards with effects so they can see the preview and
> then seelct"; and for the colours, "some crazy color cards". You also
> called the 3D props section useless, because it was one switch. Then "yes
> please we will do in rounds as you mention", and on the way you asked for
> 3D props, "all the trending ones", and later for more of them under Tech.
> It was built in five parts:
>
> - **Build 1, the Text and Colour cards tiles** (`072cf64`). Text opens on
>   43 cards: Plain, then the 42 text styles, each drawn with the words that
>   will land. Colour cards opens on 30 flat colours. A click chooses a card,
>   the button adds it at the playhead, and a double-click adds it at once.
>   The first card is always what the button made before.
> - **Build 2, mixed shades** (`34a8318`). A colour card can run from one
>   colour to another, in the preview and in the export, with 12 ready-made
>   shades in the tile. In the Trimmer you can mix a second colour, change
>   the direction, or go back to one colour.
> - **Build 3, Newspaper clipping, Card ring and Looks** (`bcbf566`). Four
>   papers to choose from, one sketch of the ring (more designs can be added
>   later), and the Grade tile is now called **Looks**, with "No look" and
>   the seven looks as pictures.
> - **Build 4, two tiles leave** (`1a5407a`). 3D props and Depth / Parallax
>   are off the grid, so sixteen tiles remain. Place props is now in the
>   Library, under Props; what the depth tile said is in One photo and Beat
>   sync. The two are hidden, not deleted.
> - **Build 5, 78 props of the app's own** (`16eaaf8`). They come with the
>   app, about 5 MB, so nothing has to be downloaded. They are in seven
>   groups: Hype 9, Reactions 12, Money 10, Ideas 8, Tech 23, Creator 10 and
>   Celebrations 6. A prop placed by a spoken word now lands small in the
>   upper right, not over the speaker; props are spread evenly over the
>   video; and one never makes the video longer.
>
> Two small commits go with them: `8cf334b` (the CI file's wording) and
> `0d38951` (the overlap check in the test page). Builds 1 and 2 were pushed
> on 2026-12-23, and CI is green on both machines for each: run 51381047697
> (the Mac at the second attempt) and run 51410426885 (the Mac at the third).
> GitHub had no free Mac machine for the earlier attempts. The rest was
> pushed together on 2026-12-24 after one full check, as you asked: "can you
> do one run after all the rounds if thats easy?" CI for that push
> (`0d38951`, run 51478176680) is green on Windows and on the Mac at the
> first attempt. One timing on Windows read high in it (opening a project
> with 60 cards: 3,559 ms, against 610 and 642 ms in the two earlier runs),
> so the Windows job was run once more: green again, and 890 ms. Nothing on
> that path had changed and the Mac reads 473 ms, so it was the machine's
> load that time.
>
> **Checked** on the Mac, on the final state: typecheck clean; the full suite
> (10,174 tests passed, 70 skipped, 637 files); in the test page, 1,449
> controls checked with none missing (15 skipped), and 166 window states with
> nothing overlapping, covered, cut off or sideways, both at 1440x900,
> 1100x680 and 1920x1080. The built app was then started in real Electron
> with an empty library: the 78 props are there, a spoken "subscribe" put the
> bell in the upper right, and the exported video shows it and is exactly as
> long as the talk.
>
> **Two things were found by looking, not by the tests**, and both are fixed:
>
> - **Double-clicks that pressed the wrong thing.** Where a button changed
>   what was drawn above it or in its place, the second click fell on
>   something else: "One colour" also pressed "Put behind the subject", and
>   the same kind of fault was in the props' Clear, in One photo, in Beat
>   sync and on a pack's Get. A double-click there is now one press.
> - **A blank window.** Just before Build 5 was committed, the app's page
>   showed nothing at all, while every test was green. A few files had come to
>   need each other in a circle. It never left this Mac, and a new test
>   guards it (`docs/SECURITY.md` §26 (d)). The lesson: open the app before
>   every commit; green tests do not show a page that cannot start.
>
> **Good to know**: a mixed colour card opened in the public 0.1.0-beta.1
> keeps its mix in the file but exports as its first colour alone (read in
> that version's code, not tried).
>
> **Not tried**: the installed app; Windows by hand; dragging a prop from the
> Library onto the timeline in the real app (the real-app check used Place
> props); a real project with props carried between the installed app and
> this checkout, or between your two machines; whether the soft and dark
> mixed shades show stripes on a phone; how the cards scroll on the Surface.
>
> **What waits on you:**
>
> - Your look at the 78 props: say which to redo or drop. Dropping one is
>   easy only before the release, because after it a project may be using it.
> - Whether you want real company logos (you named Claude, Google and Meta).
>   The session's advice is no: they are other companies' marks and need
>   their permission. The product names are trigger words instead, so a
>   spoken "Claude" or "ChatGPT" brings the robot.
> - Your picture for Settings and the Notepad for the whole app. That is UI
>   Round 2, and it is not built.
> - The sticker pick. The packs stay "Coming soon" until then.
> - Your word for releasing 0.1.0-beta.2.
>
> **2026-12-24, later: you tried it, and found one.** You sent an export
> from the development app: the lock prop, with Shake on it, had a grey-blue
> square behind it, and the preview did not. The cause was the session's own
> choice in Build 5: the 78 props are saved with a palette to stay small, and
> ffmpeg drops a palette picture's clear background in front of the filter
> that Shake, the camera moves and zoom keyframes use. A person's own logo
> saved that way lost it too. Fixed (`4e8de35`): before an export the app now
> reads the first bytes of each still, and converts only a palette picture
> with clear parts, whatever the file is called. Every other picture exports
> exactly as before, at the speed it did. Checked in the real app on your
> settings, before and after, as H.264 and as ProRes at 2160x3840: the
> corners of the lock's box read the grey-blue before, and the colour behind
> after. CI (run 51519127626) is green on Windows and on the Mac at the first
> attempt; on Windows that was the old ffmpeg's first run of these export
> tests. The measurements are in `docs/EFFECTS.md` §71. To see it,
> stop the development app and start it again, then export again.
>
> Two things in that export were your own settings and not faults: the dark
> colour card was moved a little down and left, which leaves a black strip
> at the top, and the top ring had a Dissolve 309 frames long, so it faded
> in for ten seconds.
>
> One thing is how Shake works today: Shake holds the picture zoomed in (by
> 41 % at your setting) inside its own box, so a small prop grows and is cut
> flat at the box's edges. The preview shows the same. The session's advice
> was to let Shake move the whole prop, uncut.
>
> **Your answer, 2026-12-25:** you started the app again, exported again, and
> the export and the look are fine. Shake stays as it is. The camera moves
> and the keyframes will be looked at together later, as one bigger piece of
> work, when you bring it up. Nothing waits on this.
>
> Older faults met while measuring this, none of them from this round, are
> listed in `docs/POLISH.md` under "Found after Round 10". The one that
> mattered most: a clip smaller than the frame, filled into another clip's
> shape, failed the whole export.
>
> **2026-12-25: that one is fixed** (`0aa1b47`), on your word ("yes go ahead
> and fix that export bug"). It was wider than it looked. With "Fill with the
> picture below", an export failed if the picture was made smaller, turned,
> split, copied, deleted or hidden afterwards; and with no fill at all, a
> tilted clip sticker, a tilted clip with a wipe, and a sticker with Zoom in
> failed the same way. All of them export now. The window was wrong too: a
> wide photo squashed the word on screen; it now shows what the file has.
> Checked in the real app, before and after, and with the Export button.
> CI is green on Windows and on the Mac (run 51779517007). The measurements are in `docs/EFFECTS.md` §72, and what was
> found on the way and left is in `docs/POLISH.md`.
>
> **2026-12-25, later: coloured words** (`28e8e97`), on your word ("yes go
> ahead and fix the coloured words"). A photo inside a word showed fully in
> the export only if the word was white: 29 % of it in a red word, nothing in
> a black one. Now it shows whole in any colour. The word's shadow, glow or
> box is left out while a photo fills it, on screen and in the file, so the
> photo is inside the letters and nowhere else; they come back when you undo
> the fill. CI: the same run, green on both. `docs/EFFECTS.md` §73.
>
> The window as it is now is in `docs/WINDOW.md` and
> `docs/WHERE-THINGS-ARE.md`; the paths and files side is
> `docs/SECURITY.md` §26. **Nothing is released**: the public 0.1.0-beta.1
> has none of this.
>
> **2026-12-25: the sound, before the update** (`8c9adf9..546e5ae`, built for
> 0.1.0-beta.2, not released). Your words: "your order but in reverse like first
> we will do the vocals and music split in the play head with volume drag then
> the coloured words , shadow and glow shall we do it before the beta release?",
> and after you had listened to the two models, "yes the voice is clean, go
> ahead with model A". What a person will notice:
>
> - **Split vocals and music.** Right-click a clip with sound: a Vocals lane and
>   a Music lane, made on the person's own computer. It gets a 59 MB file from your storage,
>   once.
> - **The volume of a part.** Mark in and Mark out over a clip, then pull its
>   line between them, or slide **This part**.
> - **Level moves a drawn volume line**, and **Clear line** takes it off. It did
>   nothing on such a clip before.
> - **The export keeps what is quiet.** A part lowered by 12 dB came out 6 to 10
>   dB lower, because the export evened the film out by itself. Now it is 12.
>   A film that is quiet in one place stays quiet there.
> - **Sound right after a cut.** An MP3 or an M4A cut in two had a short hole at
>   the cut in the file; on Windows an M4A played from its start was 21 ms
>   early. Both gone.
> - **Loudness switched off stays off** when the project is opened again.
> - **Two reports are off.** Two libraries inside the AI helper sent usage
>   reports by themselves, to Microsoft and to Google; 0.1.0-beta.1 has both.
>   Found while building this, not by a tester (`docs/SECURITY.md` §27).
>
> **For the update's notes**, beside the above: a project with a split song
> opened in 0.1.0-beta.1 plays that song twice, because the old version does not
> know the quiet original; a film followed before is looked at once more; if
> **Follow the subject** is grey after the update, **Check again** in Settings
> brings it back. And one honest line that the app's AI helper reported to
> Microsoft and Google until now.
>
> CI: Windows was red from `6bb64cd` to `f85a63b`, for the sound faults above,
> and is green with the Mac since `a8e29bc` (run 51854349520). Not tried by
> anyone: a split on the Surface, and anything of this on the installed app.
> The measurements are `docs/EFFECTS.md` §74 to §76.
>
> **2026-12-25/26: Settings, the Notepad, and a sound that starts late**
> (`69064ad..1356214`, built for 0.1.0-beta.2, not released). Settings and the
> Notepad are your two drawings (`docs/SHEETS.md` 32 and 33), all four pieces in
> one run as you asked, with the small cards you asked for on seeing the first
> ("they good now"). What a person will notice:
>
> - **The gear opens a window** with six small cards. A press makes them one row
>   and opens that card's page under them. LM Studio and a hosted server are
>   kept side by side. **What leaves this computer** says in plain words what
>   goes out and where. **Files 3dit made** shows how big they are and clears
>   the working ones. **About** has the credits the app owed.
> - **The Notepad**, beside the gear: reminders, a calendar, notes. One for the
>   whole app, in one file on the person's computer. Reminders come up while
>   3dit is open; one missed while it was shut comes up at the next start.
> - **A sound that starts late in its film stays with its picture** in the
>   export. It could be up to half a second off after a cut; browser and screen
>   recordings are the likeliest to have it.
> - **On Windows the spell checker is off**: Chromium fetched its word lists
>   from Google by itself.
>
> **For the update's notes**: Settings looks new, and the AI keys and choices
> stay as they were; "Reminders show while 3dit is open". In the credits the
> maker's line says 3dit, with no person's name.
>
> CI: Windows was red twice for the late sounds, both times the new test and
> never an export, and is green with the Mac at `1356214` (run 51881457484).
> Not tried by anyone: the installed app, Windows by hand, a real Ollama cloud
> model. The records are `docs/WINDOW.md` §9, `docs/SECURITY.md` §28 and
> `docs/EFFECTS.md` §77.
>
> **2026-12-25/26, later: your phone, through Telegram** (`d2b07aa`, `f9f942e`,
> `190296b`). In the **development app only**, and built for no release: an
> installed app says "Not ready yet." on that page and asks Telegram nothing. It
> is your own trial first, on your phone and your Mac. What you will notice:
>
> - **Send your bot a YouTube link.** Back come the key points, each with its time
>   and the exact words; press a time and the video opens there. Then the parts
>   most replayed and where people laugh most, when the video has them.
> - **Ask about that video in your own words.** The answer is what was said and
>   when, not what the AI makes of it. "Stop" stops it.
> - **Settings > Telegram** says whether it is listening, whether it is reading a
>   video and which AI it uses. **Stay reachable while plugged in** keeps the Mac
>   from falling asleep by itself. **Disconnect** forgets the key, the phone and the
>   videos.
> - **A link from the phone may fetch a newer yt-dlp by itself**, on your word ("yes
>   3dit can download the newer yt-dlp by itself").
>
> **What you do once.** Stop the development app and start it again. Settings >
> Telegram has three steps: open Telegram on the Mac; search there for @BotFather, the
> one with the blue tick, and make your bot; paste its key into that page. Then send
> the six digits from your phone. **The key goes into 3dit and nowhere else**: not to
> the session, not into a note, not to anybody. Whoever has it can read what you send
> your bot.
> What to try is Part 6 of `docs/CHECKLIST.md`.
>
> **Its limits.** It works while 3dit is open and the Mac is awake. It reads YouTube
> only, videos with captions, up to 4 hours long. The words are YouTube's captions:
> a name may be spelt wrong, and they do not say who is speaking. The one short
> sentence over the words of a key point is the AI's and can be wrong; so is the one
> over each part when you ask "did they talk about …". Telegram carries the messages,
> can read them and keeps them. What you send while 3dit is not listening waits there
> for one day only. It sends no clips: that is the next piece.
>
> **Two small things of it are for everyone, from 0.1.0-beta.2**: the URL tile no
> longer says of a private or removed video that it has no captions, and a key typed
> into Report a problem is taken out before it is shown or sent.
>
> **Measured** on this Mac, with real YouTube, your model and a pretend Telegram: the
> key points of a 20-minute lesson came after 25 seconds, an answer after 6, and "I
> did not find this in the video." after 21. Asked about three real talks, it found
> the right place for 32 of 32 questions the talks answer; of 10 they do not answer,
> it said so for 8 and sent something near it for 2. A comedy show with no chapters
> gets weak key points; there the replays and the laughs are the useful part. On a
> talk of over two hours it found the right place for 8 of 10, at about 30 seconds a
> question.
>
> **Your first try, the same night**: your own bot, the real Telegram, your phone, a
> 28-minute talk about Claude Code. It worked the first time: five points, every
> quote and time right. What was seen: five points are few for a talk with a tip a
> minute, and you want the most a video holds, whatever its length: changed the same
> day, below. "Insights" alone was not known as a wish for the points, so it was
> answered as a question: changed too. One sentence of the AI's said a
> little more than the speaker did. "Quad" for "Claude" is YouTube's own caption,
> and **you said to leave the captions' spelling as it is**.
>
> **2026-12-26, as many points as a video holds, and your own words** (`a8c6091`, in the
> development app only):
>
> - **More points, by what the video holds.** That 28-minute talk now gives 14 where it
>   gave 5, and 12 of the 14 are worth sending, by two readers' marks. Twenty at most;
>   the smaller ones come when you send "more".
> - **Say it your way.** Whatever 3dit's own patterns are not sure of, the AI now sorts:
>   of 100 fresh messages it took 98 as they were meant.
> - **In an interview the guest's answer is shown**, where it used to quote the host's
>   question.
>
> What it does not do: of 38 places two readers called essential in five talks it finds
> 18, two more than before. That is a small model's judgement. The points take 24 to 57
> seconds. Asked about something false ("why did he say these are useless?") it can still
> show real words that do not answer; guards for that, and for silly messages, are for
> later on your word. The numbers are in `docs/LLM.md`.
>
> CI: `a8c6091` green on Windows; GitHub had no Mac for it that day. The Mac half ran
> with `79f12a2` (run 52021494121): green.
>
> **Not tried**: Windows; a private, age-limited or live video; a hosted AI; sleep
> and a closed lid; hours with 3dit's window closed; Stay reachable on battery;
> Telugu with the real model.
>
> **What waits on you**: whether the points are too long to read with one hand;
> whether the phone should buzz when the points are ready (it buzzes at "Got it",
> and that message then becomes the points without a sound); and how the first page
> reads in a small window.
>
> CI: red on `190296b` on both machines (run 225), in two of the phone's own
> tests and in nothing of the app: one read a settings folder all the tests share, one
> did not wait for a slow disk. Green on both with `dfd9c61` (run 226, 2026-12-26).
> The records are `docs/WINDOW.md` §9.5,
> `docs/SECURITY.md` §29, `docs/LLM.md` ("Built: the phone's asks") and
> `docs/WHERE-THINGS-ARE.md`, Settings > Telegram.
>
> **2026-12-26, later: a word in its own colour, a shadow, a glow** (`c30248e..f96e62b`,
> built for `0.1.0-beta.2`, not released). Your go: "yes go ahead with the coloured
> word, shadow and glow".
>
> - **A word in its own colour.** Under a text card's words each word is a button: click,
>   and it takes a colour, which stays on it whatever you type. **Glow** stands under
>   Shadow, with its own colour.
> - **Shadow and Glow on a clip**, one row under Rotate: photos, videos, stickers, props,
>   Library titles, rounded windows.
> - **Eight glows** in Colour cards, and any mixed card can be one ("From the centre out").
>
> **Older faults found on the way and mended.** Some change what you see:
>
> - On screen, a rounded or masked window, a wipe and a photo with a Depth move now look
>   as they do in the file, and a soft edge fades out instead of ending in a line.
> - In the file, two things now look as they do on screen, so **an edit made before can
>   export a little differently**: a rounded window with a wide soft edge was half
>   see-through, and a tall window's corners were too round.
> - With Fade, Slide or Zoom out, a style's one different word keeps its look in the file,
>   in captions too.
> - Footage dragged up past a track that is taken goes where you drag it. It used to stop
>   behind the clip on the way, and Undo then took too much back.
> - The words box on the picture no longer brings your old words back.
>
> The reference reel was made by hand in the built app on the Mac (the glow card, +V and the
> drag, the shadow, the blue word), saved, opened again and exported: beside the screen
> the file differs only along edges, by a pixel.
> 13,005 tests (150 skipped), every control found, nothing overlapping at three sizes.
>
> CI: `79f12a2` green on the Mac and red on Windows (run 52021494121), and rightly: a
> rounded window with a soft edge was exported as noise there, because the 2018 ffmpeg's
> threads share one set of numbers (`docs/EFFECTS.md` §80). Mended in `f96e62b`, with a
> test that refuses it on the Mac; run 52025454642 green on both. No release had it.
>
> **Not tried**: Windows by hand; an old project of yours exported again.
>
> **Next, small, on your word**: one word of a CAPTION in its own colour.
> The records are `docs/EFFECTS.md` §79 to §81, `docs/WINDOW.md` §8.8,
> `docs/SECURITY.md` §30, `docs/POLISH.md` (items 17 to 23 of what was found) and
> `docs/CHECKLIST.md` rows 15zd to 15zg.
>
> **2026-12-26, evening: sixty more props** (built for `0.1.0-beta.2`, not released). Your go:
> "yes go ahead and make the 60 new props".
>
> - **138 in all, nothing to download.** Six new headings in the Library's Props drawer, Food,
>   Style, Home and shop, Nature, Life, Travel and sport, and eight more under Creator.
>   Modelled by the session in Blender like the first 78: no third-party model, no logo.
> - **They answer to words**: 1,183 now, 694 before. Of 200 typed lines 190 find a picture
>   where 87 did (that count is with a second, looser list which only the coming posters
>   will use). A few words moved to the picture that fits: "travel" brings the airplane
>   and not the globe, "song" the music note.
> - A helper named all sixty without being told what they were; seventeen were then mended.
> - **Found by opening the drawer**: it drew 120 tiles at first, in A to Z order, so with 138
>   the first groups had holes. All of the app's own are drawn at once now.
>
> In the built app on the Mac: thirteen headings, 138 pictures drawn, and one export with all
> sixty in it, each with its ground clear. **Not tried**: Windows by hand.
> `docs/ASSETS.md`, `docs/AUTOMATION.md` §2a.
>
> **2026-12-27: the groundwork of "My words, my photos"** (`97fba8a..bd077d1`, built for
> `0.1.0-beta.2`, not released). Your go: "yes go ahead with the build, one poster in three
> lines". The tile itself, inside Narration, is the next build; what it stands on is in the
> app already, and works by hand:
>
> - **Printed dots**, in the Trimmer of any photo, prop or still sticker: ink on paper, three
>   sizes of dot, the colours yours, the person or the thing cut out.
> - **Shape**, on a colour card: circle, bar, star, brush, dots.
> - **Line gap**, on a text card.
> - **Two more letters without the library**: Anton and Bricolage Grotesque.
> - **The posters' engine**, with your twenty layouts. No button reaches it yet.
>
> **What you may notice**:
>
> - Words in Bricolage Grotesque that ask for bold are now really bold, and 5 to 7 % wider.
>   The app had always drawn that face thin.
> - Finding a person takes about 8 GB of memory for some ten seconds.
> - A person cut out and left alone on the timeline stands on black: put a colour card on
>   the track under them.
> - The outlines stay on the computer that made them; on another one the photos are printed
>   whole until you press **Make them again**.
> - A project that uses a shape needs `0.1.0-beta.2` on both computers: beta.1 draws the whole
>   card.
>
> **Found by the session in the real app, and mended**: a card whose file gave it no version
> kept its first shape on screen whatever was pressed after (`42d74f9`); "Line spacing"
> touched its slider, so it is "Line gap" (`bd077d1`); a child at a parent's shoulder was not
> seen as a second person (`a2ee44d`).
>
> **Checked**: the harness page finds all 1,741 of its controls; 209 states with nothing
> overlapping at three sizes; and in the built app on the Mac a poster was made by hand from
> your own photo, with the real finder, exported and opened again: the file differs from
> the screen only along edges. No log line holds the photo's name.
>
> **Not tried**: Windows by hand, above all the 8 GB; the installed Python pack's memory after
> two cuts in a row; ten posters exported on the Surface (5.4 GB on the Mac); a real portrait
> with fair hair and light clothes, which may print grey.
> CI: `b278ded` green on the Mac and on Windows (run 52064891418).
> `docs/EFFECTS.md` §82 to §84, `docs/SECURITY.md` §31, `docs/CHECKLIST.md` rows 15zh to 15zm.
>
> **2026-12-27, later: Narration is a tool, and every prop has its own sound** (`19d439e..d98daab`,
> built for `0.1.0-beta.2`, not released). Your words: "yes go ahead with the build", of the
> sounds "all good", and after watching the first film made with it: "everything is good the sonds
> and the posters they landed good".
>
> - **Narration > My words, my photos.** Type your lines, drop your photos, press Build. One line is
>   one poster; the big word, the picture, the design, its background, the colours, the dots and the
>   time can each be changed, before and after. Your words are never changed. **Write it for me**
>   stands beside it, "Coming soon".
> - **Divide it** cuts a long line into short ones: the AI model says where when one is running, else
>   a rule does.
> - **Library > Props > Prop sounds.** The fifty recordings you approved, on all 138 props, on the
>   posters too. Each is set as far under a quiet voice as under a loud one.
> - **Upload shows your own files only**, not the pieces the app made for the posters.
>
> **What you may notice**:
>
> - The photos go to the lines in the order you added them. Choosing the right photo for each line by
>   its words is the next build, with the song and the voice.
> - Without the AI helper and the subject finder a photo is printed whole.
> - Twenty-five posters take about two minutes to export on the Mac, six about half a minute.
> - The preview ends at the video's edge now. Only the clip you select is seen past it.
>
> **Found by the session in the real app, and mended**: a strip across the tick of "She said yes" left
> a plain disc, and across a heart no heart at all; 3dit puts that design by itself only over 43
> pictures now, chosen from posters it had exported (`a0e6f8f`, `4702cbd`).
>
> **Found by reviewers where the tile and the sounds meet, and mended before you use it for real**:
> eleven faults, and twelve smaller ones when the mended code was attacked again. The three bad
> ones: after two lines were swapped and Build pressed, a prop's sound could stand up to three
> seconds from its prop; with a prop placed by hand before the posters, a deleted first line could
> leave a clip of less than no length, and the whole export failed; a clip pasted after its track
> had gone was lost. The others: posters came apart when the talk before them was sped up or cut;
> props alone in a film were pressed flat (they are lifted now only as far as they stay clean, a
> little under the film you liked); props were silent when posters filled the twelve tracks; a
> mended letter brought back a sound you had deleted; posters deleted by hand came back as fifty
> tiles in Upload; and its missing count left out the posters' own files.
>
> **For release day**: a project with posters or props' sounds is for `0.1.0-beta.2` and is
> exported there. `0.1.0-beta.1` opens and saves it without losing anything, but refuses its export
> for the sounds it does not have and draws a shaped card as a full one. That sentence belongs in
> `docs/TESTERS.md` then.
>
> Checked: 13,826 tests, both typechecks, 1,809 rows of the census with none missing, 225 states of
> the window at 1100 x 680, 1440 x 900 and 1920 x 1080 with nothing over anything or cut off, and in
> the built app by real clicks: a poster film typed, built, two lines swapped and built again, the
> talk before it made twice as fast, deleted, and brought back by Undo, each with every sound at 0
> frames from its prop; two exports, with the talk at -14.4 LUFS and with props alone.
> CI: Windows is green on `30b73d8` (run 52129396943). Its first run, on `d98daab`, failed in one
> older test that took the encoder's noise for a word (`bestClipsCard.int.test.ts`: a limit of 40
> changed pixels where a line that stands still changes by up to 35; 400 now, a word lit changes
> 1,691 and more). The Mac's job did not run on either: GitHub had no machine to give ("not acquired
> by Runner"). The whole suite passed on the Mac here; the next push asks for one again, read it
> then.
>
> `docs/EFFECTS.md` §85, `docs/SECURITY.md` §32, `docs/WINDOW.md` §8.9, `docs/CHECKLIST.md` rows 15zn
> to 15zt.
>
> **2026-12-27, afternoon: Match photos, and posters on a song or a voice** (`978bfd3..d7a7357`,
> built for `0.1.0-beta.2`, not released). Both are in **Narration > My words, my photos**. You sent
> a recording of your voice and a song and asked that a song that is too short "should loop to the
> full"; of the two films made with them you said "perfect i loved them".
>
> - **Timing**, a fold above the foot: the posters change on the beats of a **Song**, or each comes
>   when your **Voice** says its line, with the big word on the word, or they stay as long as it
>   takes to read. **Add a song**, **Add a voice**; 3dit moves neither.
> - **Use the words I said** writes the words of your recording into the box, a sentence to a line.
> - **A song that is too short repeats** to the last poster or your last word: it is taken up on the
>   beat where it is loud, not at its quiet beginning. One that is too long ends with the posters.
>   **Play it once** turns the repeating off.
> - **A song under your voice** is turned down, and steps back while you speak.
> - **Match photos**: the AI looks at your photos and picks one for each line.
>
> **What you may notice**:
>
> - Match photos is right for about half of the lines (76 of 143 made-up ones, against 34 in the
>   order the photos were added); about three in ten get a photo that does not suit, and the rest
>   get none. So it is a press, and what you picked stays.
> - A sound you drag onto a track is asked about once, "a song, or your voice?". Before the answer
>   nothing of it is cut.
> - A poster comes when its line is said, so a long pause leaves one standing for that long.
> - Without the AI helper a song has no beats: then the posters go by length, and the song is
>   repeated whole.
>
> **Found by reviewers and by random presses, and mended before you use it for real**: with a voice
> a song longer than the posters ran on over a black film; **Split vocals and music** on a repeated
> song left the rest of the film without music; a song cut with S was torn apart by the next Build
> when a poster before the cut went; the last short piece of a cut song came out shorter than
> nothing, and the export would have failed; a song that fades out was played down into its fade
> and burst in again at full loudness; a song with a rest in it was taken to end there; and the
> place a song is taken up at was up to 57 ms beside the beat (1 ms now for most of 33 songs made
> for it; two of about five seconds are still 40 and 52 ms off).
>
> **Not tried**: Windows by hand; a recording of an hour as the voice; two different songs in one
> film of posters by ear; Match photos with a hosted model.
>
> Checked: 14,076 tests (three failed in the big run: two of them only because the computer was
> busy, they pass alone; the third was a line in this work, mended), both typechecks; 1,856 rows of
> the census with none missing; 252 states of the window at 1100 x 680, 1440 x 900 and 1920 x 1080
> with nothing over anything or cut off; 2,700 random walks through the tile before the join and
> 1,500 after it, with no fault; and in the built app the two films you watched, built and exported
> once more after the mending: the same picture and the same sound to the last sample.
> CI on `d7a7357`: Windows green. The Mac job never began, GitHub had no machine for it ("not
> acquired by Runner"); the whole suite is green on the owner's Mac, and the next push asks again.
>
> `docs/EFFECTS.md` §86, `docs/LLM.md` (Match photos), `docs/SECURITY.md` §33, `docs/WINDOW.md`
> §8.9, `docs/CHECKLIST.md` rows 15zu to 15zx.
>
> **2026-12-28: My video** (`b31b0cd..4c28f57`, built for `0.1.0-beta.2`, not released). The third
> card in **Narration**: a video of you talking, with posters and labels on it while you talk. You
> asked for one poster in about three lines, and every part of it changeable.
>
> - **Hear what I say**: the AI helper writes down your words on this computer. About one line in
>   three becomes a **Poster**, a few get a **Label** beside your face, the rest nothing. Each line
>   has the three presses, and a poster has all that My words has.
> - **You are the picture**: cut out of your own video, moving, in printed dots, with your lips on
>   your voice. In My words, my photos a video can be a poster's picture too (**Begins at**).
> - **Captions** of such a talk are one row under your chin, and rest while a poster says the words.
> - **Words that were not heard clearly** are underlined, and 3dit puts none of them on the screen by
>   itself. **Next one** and **Enter** go through them; what you type over a line is what the poster
>   and the captions say.
>
> **What you may notice**:
>
> - Your own talk of 96 seconds gets 8 posters and 2 labels as it is heard, and 9 and 4 once its 14
>   marked lines are checked. The words are as they were heard until you type them.
> - The first Build prints you, which takes about half a minute; the next ones take a second or two.
>   The film takes about five minutes to export on a busy Mac.
> - Captions keep clear of the chin, not of the whole neck: lower down the phone lays its buttons.
> - Where the cut-out is not good, the whole picture is one press away.
> - Slips of the tongue stay as they were said. So did the pauses, until the block below.
>
> **Found by two first users who only had the app and the film, and mended**: the list of lines was
> hidden by the Trimmer; captions stood on the mouth; a poster of a misheard word; the same words
> read twice; a poster with nothing but "THIRD"; one doubted word that took ten sure ones off the
> screen; two silent seconds before a label; a talk of half an hour that held the window for ten
> seconds at every press.
>
> **An older fault, mended on the way**: captions in 31 of the 42 text styles (Neon, Gold, Sunset and
> others) were black bars, in `0.1.0-beta.1` too: the outline captions have by themselves was laid
> over the letters. It goes under them now.
>
> **Not tried**: Windows by hand; two people who both talk; a talk of more than 35 minutes.
>
> Checked: 14,619 tests (one more only passes by itself, as ever), both typechecks; 1,934 rows of the
> census; 287 states of the window at 1100 x 680, 1440 x 900 and 1920 x 1080 with nothing over
> anything or cut off; 1,350 random walks after the join and 240 after the last mends; and in the
> built app your own talk by real presses: 39 s to find you, 30 s to build, all 14 marked lines by
> **Next one** and **Enter**, one typed longer, one Undo and one Redo for the whole Build, and two
> exports, one with a drawn caption style. Twenty moments of window and file laid side by side: the
> same picture and the same words.
> CI on `ae23d9e`: Windows red, and rightly: the 2018 ffmpeg there mixes a frame with its neighbours
> one frame late, so a face on a poster ran ahead of its outline and of the voice, more with every
> cut. Mended in `e2aaece`, and both film tests that failed pass there now. That run was red once
> more, by the fix's own new test alone: it takes the first mix away to be like the Windows build,
> and on Windows that is done already. `4c28f57` asks first. **CI on `ba77e21`
> (run 52361620953): Windows and `macos-15` both green**, the Mac's first run since `22e8670` (it had
> had no machine at GitHub for a day), so that is where the whole suite ran on the last four small
> commits (the outline, a count of the census, these two): the 14,619 were counted before them.
>
> `docs/EFFECTS.md` §87, `docs/SECURITY.md` §34, `docs/WINDOW.md` §8.9, `docs/WHERE-THINGS-ARE.md`
> (Narration), `docs/CHECKLIST.md` rows 15zy to 15zzf.
>
> **2026-12-28, later: Cut the long pauses** (`364b7e1..10b1f15`, built for `0.1.0-beta.2`, not released). In
> **My video**, between the video and the Look, one line: "17 long pauses. Without them your video is 15
> seconds shorter." and **Cut them**. One press, one Undo, before a Build or after it; never by itself.
>
> - **It never cuts where somebody may be speaking.** A person further from the microphone, a whisper, a
>   short remark: the first build had cut whole sentences of those away as pauses. What is not surely
>   the room stays now. In your talk that means 17 pauses and not 22, and 80.6 s where 74 were possible.
> - **The rest after a sentence is longer than one inside it**: about half a second and a third of one.
> - **What lies beside the talk goes right with it**: posters, labels, captions, titles with their
>   fades; a recorder's sound or a second camera is known by its sound and cut with the talk; a song
>   under the talk is not cut; a song that begins behind it goes with its pictures, whole.
> - In a room as loud as the voice the page says so and has no press.
>
> **What you may notice**: the picture jumps at a cut, as such videos do. A small sound of the mouth stays
> at the start of your talk: 3dit cannot know that it is no word. A remark that is very faint, 16 to 20
> dB under the voice, can still lose three quarters of a second. On Windows a talk of more than about
> fifteen minutes with many pauses and posters can have too many pieces to export (by
> reckoning, not tried); Undo brings it back whole.
>
> **An older fault, mended on the way**: a phone's video with a changing frame rate, cut where a picture
> is missing, was seen up to a tenth of a second before it was heard, in every export. And a cut that
> leaves a stretch of a recording out, by hand too, had a faint tick in the exported sound.
>
> **Not tried**: Windows by hand; a real recording of two people (it was made from one voice); a talk of
> more than an hour.
>
> You watched the film of your talk without them (2026-12-28): "its perfect i can see the pauses gone
> and its clear".
>
> Checked: the whole suite, 14,754 tests, before the last commit, and after it the 145 files that touch
> an export once more, 2,168 tests, and the sound's own; both typechecks; 1,941 rows of the census; 292
> states of the window at 1100 x 680, 1440 x 900 and 1920 x 1080 with nothing over anything or cut off;
> 1,200 random walks; and in the built app your own talk by real presses: found, cut, one Undo, one Redo,
> played over the cuts in step with the clock, built, exported, and the other way round, built and then
> cut: the same 69 clips. Window and file at 18 moments beside six cuts: the same picture. All 16 pieces of
> the voice 0.0 ms from where they belong; no cut louder than the room around it. Two tests of the suite run
> out of their time on this Mac when it is busy (`reframeJob`'s "no AI helper" wants no helper;
> `reframe.int`'s "VFR p0-half"), and pass alone.
> CI on `10b1f15` (run 52439596112): Windows green, the cuts and the levels on its 2018 ffmpeg with
> it. The Mac's job got no machine at GitHub again ("not acquired by Runner"), so on macOS this is this
> Mac's word until the next push of code is read.
>
> `docs/EFFECTS.md` §88, `docs/SECURITY.md` §35, `docs/WINDOW.md` §8.9, `docs/WHERE-THINGS-ARE.md`
> (Narration), `docs/CHECKLIST.md` rows 15zzg to 15zzi.
>
> **2026-12-29: the beat, read truly** (built for `0.1.0-beta.2`, not released). The first part of Beat sync with
> videos, and it changes what is there today: every tool that keeps time to a song (Beat sync, One photo,
> Grid split, the Director, the posters, Best clips) has truer beats.
>
> - **What was wrong**: a song at 120 beats a minute was read as 117, its cuts up to 77 ms late, and one
>   of your songs at two thirds of its speed. Now 568 of 568 beats of it are within 2 ms.
> - **A song without a beat** (a film score) is known as one, and is cut on what comes in.
> - **A photo reel starts with its song.** The screen was black until the first beat, 7.5 s in one song.
> - A reel you built before stays as it is until you press Rebuild; then its cuts move.
>
> You watched two films of 45 s cut by the new rules (2026-12-29): "i liked that build perfect".
>
> **Not tried**: Windows by hand; the installed helper. A song of four minutes takes about two seconds longer to read
> than before, and a quarter less memory.
>
> Checked: the whole suite before the last small fix (no photo comes in where the song is about to end):
> 14,912 tests passed and three ran out of their time on this Mac, which was very busy. Their files pass
> alone on the final code (`phoneDay` 30, `reframe.int` 36, `salient.int` 9; that one at its third run: in the
> first its folder had no `sidecar/.venv`, so it skipped itself, and in the second its setup took more than five
> minutes). After the fix the 49 files that touch the planner, 1,156 tests, none skipped; both
> typechecks. In the built app by real presses: eight photos on 20 s of a track whose beats are known,
> built, one Undo, one Redo, exported; every change within 15 ms of its beat, and the file's pictures change
> on the frames that were planned. The census and the three window sizes were not run: no part of the
> window changed.
>
> CI on `23c257d` (run 52505408947): green on Windows and on `macos-15`.
>
> `docs/EFFECTS.md` §89, `docs/SIDECAR.md`, `docs/WHERE-THINGS-ARE.md` (Beat sync), `docs/CHECKLIST.md` row 15zzj.
>
> **2026-12-29, later: Beat sync with videos** (built for `0.1.0-beta.2`, not released).
>
> - **What you can do**: every photo and video in Upload is a numbered tile. Press them in the order you want,
>   choose Calm, Normal or Fast, press once. The cuts are on the song's hits and beats, each video shows another
>   moment every time it comes back, and only the song is heard.
> - **To change one piece**: select it and drag the Moment bar in the Trimmer. The cut stays on its beat.
> - **A big export is made in parts by itself**, of any edit: a reel of 30 pieces of 4K needed 10 GB in one go.
> - **The preview is not black after a cut any more**, of any edit with many videos: in a reel of 40 pieces the
>   second play was black for half of the time.
> - **Mute them**: clips already on the timeline are heard under the reel; the tile says so, and one press ends it.
> - **An older fault mended on the way**: a song at another speed, alone in an export, was heard too early.
> - **An older fault found on the way**: an ordinary clip whose sound is a little longer than its picture (many phone
>   clips) could show one to eight black frames right before the next clip, in the exported file. Mended in the piece
>   after this one, below.
>
> **Not there**: it does not know what is in a video, so it picks no best moment. A tall reel shows
> the middle of a wide video: press **Reframe to 9:16** over the picture after the build and it follows the
> person in every piece (a Rebuild takes that back). 4K plays at about twelve pictures a second in the window here (the
> file is right); smaller copies for playing would be a piece of their own.
>
> **Not tried**: Windows by hand, real phone videos, Reframe to 9:16 on a reel with a real person in it.
>
> Checked: 15,309 tests, none failed, 84 skip themselves; both typechecks; the build. Attacked three times
> by others than its writers and mended after each. In the built app by real presses: six made-up videos and two photos
> on 42 s of one of your songs, upright, Normal and Fast, built, undone, redone, a moment dragged, exported: every cut
> on its own frame, every piece the right moment of the right file, no black frame. The preview over forty pieces, twice
> each: no black picture in 1080p, 4K and 4K HEVC, at 1.5 s and at .8 s a piece; with the tile open and forty 4K videos
> in it, .7 s once. On the page of the app's own checks 1,978 buttons and labels, all there, and at three window sizes
> nothing over anything else.
>
> CI on `2bf5cd0` (run 52588078131): green on `macos-15`; three tests red on Windows, each the test's own
> fault and none the app's (bare names in a caption list, a `/` in a compared path, and 300 MB of a file that
> took CI's disk two minutes). Every export in parts was right on the 2018 build.
>
> `docs/EFFECTS.md` §90, `docs/SECURITY.md` §36, `docs/WINDOW.md` §8.10, `docs/WHERE-THINGS-ARE.md` (Beat sync, the Trimmer),
> `docs/PRODUCT.md` 4.8, `docs/CHECKLIST.md` rows 15zzk to 15zzo and 35d.

>
> **2026-12-31: three older faults of the export, and half the memory** (built for `0.1.0-beta.2`, not released).
>
> - **No black frames before a cut.** A clip whose sound is a little longer than its picture (many phone clips)
>   ended in up to eight black frames in the exported file; a screen recording whose last picture stays for seconds
>   was black for all of them. A clip goes on with its last picture now, as the window always showed it. A
>   slowed or held clip cut from behind the last picture made the whole export fail; it does not.
> - **A cut-up talk takes half the memory to export**: 20 pieces of 1080x1920 with their sound 5.7 GB, now 2.5, in
>   the same time.
> - **A screen recording cut where nothing moved** began, in the file, with the picture that comes seconds later. Now
>   with what was on.
> - **Beside these**: a photo in a project of 60 frames a second ended in one black frame at one length in four; a
>   clip turned by keyframes left pieces of itself around it (`docs/POLISH.md`, "Found after Round 10", item 8); a freeze
>   from an old AVI or MKV ended a frame or two early.
> - **And one that CI found**: an export with a clip from the very end of a film trimmed on a phone could fail.
>
> **Not tried**: Windows by hand; a real phone's clip and a real screen recording (all made-up films here).
>
> Checked: 15,401 tests, none failed, 84 skip themselves; both typechecks; the
> build. Looked at by others four times and mended after each; thousands of clips of every kind against the version before:
> an ordinary edit is the same to the byte. In the built app: a project with each of the three, opened and exported, every
> frame the right picture.
>
> CI on `fcebc2b`: green on Windows; its macOS job got no machine. On `9ba9a85`: five red on Windows, all in
> `filmEnd.int`: one the fault with the phone's film above, four the tests' own films, which the 2018 build writes without
> their last picture. On `964f47a`: green on Windows (run 52998827204). The macOS job got no machine at GitHub in all
> three; the whole suite is green on this Mac.
>
> **2026-12-31, later: made ready for 0.1.0-beta.2, nothing released.** The version is raised and `docs/TESTERS.md`
> brought up to date with it, so test installers can be built. `docs/CHECKLIST.md` begins with a short list of fifteen
> steps for the installed app. The website's words for that day wait for the owner's yes.
> **CI on `25c49ce` is green on both, `windows-latest` and `macos-15`** (manual run 53002887770, attempt 3; the Mac's first
> since `2bf5cd0`), and both installers are built: `forge-macos-15` 177,308,820 bytes and `forge-windows-latest`
> 170,500,303, zipped, kept 14 days. Nobody has installed them. GitHub has too few Macs for everybody since 2026-12-22
> (actions/runner-images 15291): a job nobody picked up in 15 minutes is cancelled, and `gh run rerun <run> --failed` asks
> for the missing ones alone.
>
> `docs/EFFECTS.md` §91, `docs/CHECKLIST.md` rows 15zzp and 15zzq.

> **2027-01-01: Settings in short words, and a crash of smooth slow motion** (built for `0.1.0-beta.2`, not released).
> The owner's wish after the new website: Settings' six pages are names, values and buttons, with a contact card
> (`docs/WINDOW.md` §9.6, `docs/SECURITY.md` §37). Its first run on CI was red on Windows for a test that read the Mac's
> name of a button, and for ffmpeg itself, which ended twice making smooth slow motion: a fault in both builds we ship on
> nearly every picture size, 1080 included (`docs/EFFECTS.md` §92). Mended by another mode of the same filter; the picture is
> the same to the eye. `0.1.0-beta.1` has the fault, so a person there could lose an export with Smooth on (the crash itself
> was not had again: 168 tries on CI's Windows).
> **The test installers of run 53002887770 are out of date**: they have the old words and the fault.

> **2027-01-01, evening: `0.1.0-beta.2` IS PUBLIC.** The owner put both test installers on, on the Mac and the Surface, and
> said: "everything on both machines sounds good to go, even on the windows slow motoin fix worked no black i tried exporting
> and narration and video editing with export worked well lets make it live now".
> **The pair that is public is the pair they tried**, byte for byte: manual run 53227065348 at `051bf9b`, green on both.
> `3dit-0.1.0-beta.2-mac-arm64.dmg` 177,616,437 bytes, sha256
> `0d4c945035be75a88f89965f6fa3df7956b672a565084b929ca3608508ffb2ae`; `3dit-0.1.0-beta.2-windows-x64.exe` 170,487,704 bytes,
> sha256 `ca37b0fbecde99ce2dbc995b976fd22c67a154eb333c3897ea9b82531fb5debc`. Order of the day: the website (links, sizes, sums,
> no more "Coming soon" on what is in it, the sticker packs' offer taken off), then `publish-downloads.mjs` (dry, then
> real; `latest.json` last), then the tag `v0.1.0-beta.2` on the commit they tried. The tag's run 53236662308 builds its own pair
> for the draft, the archive; it is not put up. Each address was read back: the same bytes, and `latest.json` names beta.2.
> No announcement, on the owner's word: people get it by the app's own bar.
> **Not seen by the session:** the bar in an installed 0.1.0-beta.1, and which of S1 to S15 were done beyond those words.

## 0. What "beta" means

A tester can **install, open, edit, direct an ad and export a playable file
on macOS arm64 and Windows x64, with nothing embarrassing** — and can tell
us what happened when something goes wrong. Everything below is measured
against that sentence. The bars of PLAN.md §0 (the ratings, the blind
preference) are C5's and come after; a beta is what gets real users' runs
into `EVAL.md`.

The rules do not change for release work: measure, do not assume (CLAUDE.md);
every regression test is mutation-checked; every render change gets a real
ffmpeg render check under `tests/output/<check>/`; every push is read at
github.com/spyki-a/forge/actions; each step ends with typecheck, the full
suite written to a file and `$?` checked, commit, push, CI.

## 1. The order, and why

Runtime failures first (a tester who cannot get an ad out on day one stops),
then the things a tester will meet in the first hour, then the release
mechanics, then the smoke test that proves the installer, then the remaining
Phase C work that the plan already lists. Twelve steps to the installer, two
more to a careful closed beta.

| step | what | days |
|---|---|---|
| R1 | the even-grid fallback when there are no beats | 0.5 |
| R2 | the first-hour bugs (six of them, plus 7–9 from `CLIPS.md`) | 1.5 (7–9's 1.5 counted in `CLIPS.md` step 0) |
| R3 | copy rules and one blind rating run | 0.5 + your 45 minutes |
| R4 | beats without Python: a TypeScript beat tracker (the full route is `CLIPS.md` Step P, planned in its §3a on 2026-10-14 and **built 2026-10-14/16**; its exit, the clean Mac and the Surface, is yours) | 3 (Step P's 9.5–13 counted in `CLIPS.md`) |
| R5 | portrait phone media: rotation and EXIF — DONE 2026-10-08 | 1.5 (built first, in `CLIPS.md` step 0, §3.1) |
| R6 | the library pack's fonts and licences — DONE 2026-12-08 on the build side | 0.5 |
| R7 | name, app id, icon, version — DONE 2026-12-08 on the build side | 0.5 (once you decide) |
| R8 | macOS signing, at least ad hoc — DONE 2026-12-08 on the build side, ad hoc | 0.5 to days |
| R9 | a release page from a tag — DONE 2026-12-08 on the build side, never run (2026-12-08: the release is on your storage; the draft is the archive) | 0.5 |
| R10 | the tester guide, and the Ollama run — the guide and hints DONE 2026-12-08 on the build side; the Ollama run not done | 1 |
| R11 | a log file and Help › Show Logs — DONE 2026-12-03 on the build side | 1 |
| R12 | clean-machine smoke test, both platforms | 2 + what it finds |
| R13 | the rest of C4: glitch and liquid | 2 to 3 |
| R14 | the beta.2 list | 2.5 to 4.5 (the Indic fonts' half day is counted in `CLIPS.md` §6.20, decided 2026-10-21 and built 2026-10-29/30, `6bc8b07` to `ae3e48f`) |

R1 to R12 is 13 to 15 working days; R13 and R14 make a careful closed beta
about three weeks of work once R1 starts. Four things wait on you: the name (R7), whether to
pay Apple (R8), 45 minutes of rating (R3), and the Freesound originals (R14).
*(2026-12-08: the name is decided and built (R7); Apple is not paid, so
the Mac build is signed ad hoc (R8); the rating and the originals still
wait.)*
**The total is unchanged by the 2026-10-05 edits**: R2's items 7–9 (1.5
days) and R4's full route (Step P, 9.5–13 days as planned on 2026-10-14) are counted once, in
`CLIPS.md`, which now runs before R1; they are done when the beta resumes.
What changed is the order: R5 is `CLIPS.md` §3.1, in its step 0, so it is
also done by then, and R1–R12 leave 11.5 to 13.5 days when the beta
resumes.

*(2026-12-03: R4's cheap route is dropped and four items join the list
(the first-run setup screen, Report a problem, the update notice, the
security review and its fixes; the Clean preset's font, 0.5, is counted
beside them; the top block's "2026-12-01, later"). Done
on the build side: R1, R2 and R3's rules (2026-12-01, `d1ed923..baa41a0`),
the security fixes (`679786b..9d51c68`) and the Electron and sharp
updates (`cbf64db`), 2026-12-03; R3's rating is yours and not done. Next:
the Clean preset's font, then R11 with Report a problem and the update
notice, the setup screen, R6 to R9, R10, R12; the day sum is the top
block's of 2026-12-03. No estimate in the table changed.)*

*(2026-12-03, later: the Clean preset's font, R11 with Report a problem
and the update notice are built on the build side (`cae2057..075df5c`),
so R11 is marked done above; Report a problem's receiver is not
deployed. Next: the user's check list on both machines
(`docs/CHECKLIST.md`), the setup screen, R6 to R9, R10, R12; the day sum
is the top block's "2026-12-03, later". No estimate in the table
changed.)*

*(2026-12-08: the setup screen, R6, R7, R8, R9 and R10's guide and hints
are built on the build side (runs A and B, `e35b5a7..81aab0a`), and
R11's log takes file names out and Help has one report item; the
receiver is deployed. So everything through R11 is built on the build
side, R4 dropped and R10's Ollama run after the beta; what is left is
R12, with you. No installer has been built from any of it. The day sum
is the top block's of 2026-12-08. No estimate in the table changed.)*

---

## 2. The steps

### Three items before the beta, agreed 2026-11-18 — DONE 2026-11-20 on the build side

The user listed them from their recordings on 2026-11-18 and put them
after `CLIPS.md`'s phase 3 and before the beta (`CLIPS.md` §16.86). They
are not R steps and not steps of `CLIPS.md`, and no day total here or
there changes for them (the session's rough estimates, said on
2026-11-18: about half a day, about two days, about one day plus one).
Each was built, read on the harness page on the Mac, pushed and green on
both CI runners on 2026-11-20; nothing of them has been read in the
development app or on the Surface.

1. **The timeline's scroll — DONE 2026-11-20** (`b38863b`). Was: the
   track-header column scrolled on its own and the lanes beside it did
   not, and the scrollbars were drawn only under the pointer. Now
   (`src/renderer/src/components/Timeline.tsx`): the lanes
   (`data-timeline-lanes`) are the one scroller, both ways; the header
   rows (`data-timeline-headers`) follow them up and down by a
   `translateY` (`syncHeaders`) and never scroll themselves; a wheel over
   the headers scrolls the lanes; the two scrollbars are always drawn, 12
   px (`.timeline-scroll`, `styles.css`); `HEADER_WIDTH` is 172 (was 128)
   and each track's Remove is drawn at 0.6 opacity without a hover.
   `tests/follow.test.ts`, mutation-checked. CI run 44729664926.
   **Left, the user's**: the development app, and the Surface (touch, and
   Windows' classic scrollbars). `WHERE-THINGS-ARE.md`'s Timeline.
2. **A choice of speech model — DONE 2026-11-20** (`161450a`, `3da8761`,
   `716a82a`, `80f92a8`, `1b366ef`). Was: only faster-whisper `small`
   (`src/shared/sidecar/protocol.ts`), and Telugu, Hindi and Hinglish came
   out wrong. Now: `asr.model` and `asr.transcribe` take `params.model`,
   one of `SPEECH_MODEL_NAMES` (`'small'`, `'medium'`, `'large-v3'`,
   `src/shared/asr/speechModel.ts`; omitted, `'small'`), each pinned to one
   commit; Settings → AI helper (Python) shows "Small · 464 MB · fastest",
   "Medium · 1.4 GB · more accurate, slower" and "Large · 2.9 GB · most
   accurate, slowest", each absent model with its own press "Get the
   speech model · <size>"; choosing never downloads; main reads the
   choice at each ask and sends it, whatever the window sends; the helper
   keeps one model loaded at a time. CI run 44800769033. **Left, the
   user's**: the real Medium and Large downloads (nothing was downloaded
   in the build), and whether Hindi, Telugu and Hinglish land better with
   them, and their speed on the Mac and the Surface: not measured.
   `CLIPS.md` §3a.4's note of 2026-11-20, `SIDECAR.md`.
3. **Remove, a right-click menu and folders on the uploads — DONE
   2026-11-20** (`bb21eee`, `5b9160a`, `a0a16af`, `49c836e`). Was: no
   Remove and no right-click menu on the Upload panel. Now
   (`src/renderer/src/components/MediaPool.tsx`): a right-click on a tile
   opens its menu, Add to timeline, Transcribe (a file with sound),
   Relink… (a missing file), "Show in Finder" / "Show in Explorer" / "Show
   in folder" by platform, Move to, and last "Remove from project", which
   never touches the file on disk: an unused file goes at once (one undo
   step), a used one asks first ("Used by 3 clips on the timeline",
   "Remove it and its 3 clips", "Keep it"), and it waits while a reel, a
   grid or Direct is building. Folders, one level, live in the project
   (`MediaAsset.folder`, `Project.folders`): "New folder" at the MEDIA
   heading, rename, remove (its files stay), Move to, drag a tile onto a
   folder; a folder dropped from Finder or Explorer becomes one of the
   same name (`src/main/dropFolder.ts`). CI run 44819654305. **Left, the
   user's**: a real folder drop from Finder and Explorer, Show in Finder
   or Explorer, the development app and the Surface (its touch screen
   included); and whether one level of folders in the project is what the
   user meant, the session's reading of their words, not confirmed
   (`CLIPS.md` §16.87; the items left to decide, §16.88).
   `WHERE-THINGS-ARE.md`'s Upload.

### R1 — No beats is not no ad · half a day — DONE 2026-12-01 on the build side

**What is wrong.** `analyseBeats` is awaited unguarded in `direct()`
(`src/renderer/src/store.ts:1790`), so a fresh install — no sidecar, no
Python — gets an error toast and no ad. PLAN.md §9's even-grid fallback
(`DEFAULT_TARGET_SHOT_SECONDS`, the recipe's curve at its `tempo`) never
runs, although `gridsFor` already accepts `null`.

**The fix.** Catch the sidecar's failure in `direct()` and pass `null` into
`gridsFor`; the notice says "no beats — cut to the recipe's tempo". The same
guard for the reel (`buildReel`) and the grid split, which share the call.

**Tests.** `tests/renderer/directStore.test.ts`: a bridge whose
`analyseBeats` rejects still lands an ad, with the note; mutation: remove the
catch. `tests/directorRhythm.test.ts` already covers the grid without
analysis — assert the tempo it takes. The degraded-mode row "no sidecar" in
PLAN.md §9 gets its render: `tests/integration/degraded.int.test.ts`, one
case per row as they land (R1 starts the file).

**Built 2026-12-01** (`d1ed923`, `0920c0c`, `baa41a0`), **pushed
2026-12-02**; the session's design and its agents', within this entry as
written. `beatsFor` (`src/shared/director/run.ts`) asks for the song's
beats once and never throws. No music: nothing asked, no note. An ask
that fails (no AI helper, a helper that stopped; the error's text goes to
`console.warn` only, never to the screen) gives no analysis and
`BEATS_UNREAD_NOTE`, "The song's beats could not be read, so the cuts
follow the recipe's own tempo. To cut on the beats, see the AI helper in
Settings.", or, with its `helperAbsent` option, `BEATS_NEED_HELPER_NOTE`,
"Cutting on the song's beats needs the AI helper, so the cuts follow the
recipe's own tempo. Install it in Settings, then direct again.". An
answer the rhythm engine would not cut on gives no analysis and
`NO_BEATS_NOTE`, "No beats to cut on were found in the song, so the cuts
follow the recipe's own tempo.". "Absent" is the store's
`helperStatus.state === 'absent'` (the AI helper not installed), the same
test as the reel's below, so a helper that is installed but stopped is not
told to install it. `isMusical` (`rhythm.ts`, now exported: two or more
beats and a tempo above 0) is the one test `rhythmGrid` already cut by, so
the cut and the note are decided by the same predicate; without beats
`rhythmGrid` lays the even grid at the recipe's own tempo, inside the
music's window. The Director shows whichever of the three (`BEATS_NOTES`)
on its own line under the result (`data-no-beats-note`), never among the
folded notes. Grid split and Strip flashes read through the store's
`readBeats` (null on a failed ask, never thrown) and build on their own
even pace; their toast after the count ("<n> pieces from the music's start
— …", "<n> flashes — …") is `tileBeatsLine(unread, status)`:
`TILE_BEATS_NONE` "no beats to land on were found in the song, so they
keep an even pace" (read, too few), `TILE_BEATS_UNREAD` "the song's beats
could not be read, so they keep an even pace. To land on the beats, see the
AI helper in Settings." (the ask failed), `TILE_BEATS_NO_HELPER` "landing
on the song's beats needs the AI helper, so they keep an even pace. Install
it in Settings, then try again." (failed, helper absent). Beat sync and One
photo cut on nothing but the beats: a failed ask builds nothing and toasts
`reelBeatsLine(status)`, `REEL_BEATS_NO_HELPER` "This tool cuts on the
song's beats, and reading them needs the AI helper. Install it in
Settings, then try again." when the helper is absent, else
`REEL_BEATS_UNREAD` "The song's beats could not be read, and this tool cuts
on them. Try another song, or see the AI helper in Settings." (a status
not yet read, null, takes the second); a song read with too few beats
keeps their older toast, "No beats found in that track". No error text
reaches the screen from any of the five; Clip it's music sync is
untouched. The first wordings changed twice: piece 1's fixer made "could
not be read" into "were found" (also said when a song was read and had too
few), and the whole-group fixer split a failed ask from a song read
(`baa41a0`), so a fresh install is not told its song has no beats.
**Render check**: `tests/integration/degraded.int.test.ts` renders PLAN.md
§9's row for no AI helper, with no model either: three lavfi colour stills
and a sine song, an ask rejecting as main's `audio:beats` does without the
helper (`helperAbsent`), built as `direct()` builds it and exported through
`bakeForExport` and `buildRenderPlan`; it asserts `BEATS_NEED_HELPER_NOTE`,
the standard cut, 12 s as asked, every shot starting on the recipe's own
beat (Product reveal at 100 BPM, 18 frames), each shot its own colour, and
the file sampled two frames either side of every cut (the cuts at frames
162 and 180, piece 1's fixer's reading). Unit and store tests:
`tests/directorBeats.test.ts`, `tests/renderer/noBeatsTools.test.ts`,
`tests/renderer/directStore.test.ts`, `tests/renderer/directorNotes.test.tsx`.

**Changed 2026-12-09** (`c8425bb`, `11d7b96`; the session's design and its
agents'), your "ill go with your recommendation" (the top block of
2026-12-09): **Strip flashes' tile is hidden for 0.1** (`HIDDEN_TOOLS` in
`src/renderer/src/components/shelf/tools.ts`), so no person reaches its
build; its code, its `tileBeatsLine` toast and `noBeatsTools`' tests stay,
untouched. **Grid split's panel line** no longer says the pieces arrive
"one per beat": "One photo cut into pieces that arrive one after another,
as often as Cadence says, until the picture is whole. With a song whose
beats can be read, they land on the beat." (its first two sentences;
`GridSplit.tsx`; with no song,
or beats unread, the even cadence above). Its toasts are unchanged.

### R2 — The first-hour bugs · a day and a half — DONE 2026-12-01 on the build side

Six things a tester meets in the first hour, each hours, and, since
2026-10-05, three bugs in what ships today from `CLIPS.md` (items 7–9
below), each with a test that fails when the bug is put back:

1. **Length clamps each keystroke — DONE 2026-12-01** (`src/renderer/src/components/Director.tsx:265`):
   typing "30" gives 60. Clamp on blur, not on change.
2. **Library stickers join the pool — DONE 2026-12-01** (`src/shared/director/menu.ts:113`)
   and can be cast as shots. `buildSlots` skips assets the catalogue owns
   (their `broughtBy`, and the sticker kinds).
3. **Nothing can be removed from the pool or left out of the ad — DONE
   2026-12-01**: one wrong
   import lands in every ad in that project. A "leave out" toggle per pool
   item in the Director panel, persisted on the asset (`MediaAsset.excluded`),
   honoured by `buildSlots`. *(2026-11-20: a file can now be removed from
   the project, "Remove from project" on the Upload panel's right-click
   menu, above (§2's "Three items before the beta"); the "leave out" toggle, which keeps a file in the project
   and out of the ad, is not built.)* *(2026-12-01: built, below.)*
4. **No model gives a wedding brief the Energy recipe — DONE 2026-12-01**
   because the default
   tone is energetic (`src/shared/director/recipes/index.ts:174`): the tone
   table's fallback reads the brief's words (wedding, product, fashion) before
   the tone.
5. **Errors show internals — DONE 2026-12-01**: "Error invoking remote method" and "code
   9009". One `describeError` in the store that turns IPC and sidecar errors
   into the sentence the user needs (the sidecar one already exists in
   CLAUDE.md's table: "Python is not installed"); the crash dialog stops
   saying nothing autosaves.
6. **A moment whose bake throws** — DONE 2026-09-27: `exportBake.ts` leaves
   the moment out (`tests/moment.test.ts`, mutation-checked).
7. **Every split clicks** — DONE 2026-10-05 (`9a85d9f`): `adelay` in
   samples (`tests/integration/audioSplit.int.test.ts`, mutation-checked,
   green on the 2018 build in Windows CI; `CLIPS.md` §3.3, `EFFECTS.md` §39).
   Was: (`CLIPS.md` §3.3) the audio delay is rounded to
   whole milliseconds (`plan.ts:1761`); at 30 fps frame 47 lands 16 samples
   late at 48 kHz, a measured click. `adelay` in samples instead.
8. **Zoom keys on a video clip export a frozen frame** — DONE 2026-10-07
   (this change): footage and a moment's frames get `fps=<rate>,zoompan=…:d=1`
   in `plan.ts` (`tests/integration/zoomVideo.int.test.ts`, 60 and 29.97 fps
   sources, mutation-checked; the 2018 build is the next push's Windows CI;
   `CLIPS.md` §3.4, `EFFECTS.md` §46). Was: (`CLIPS.md` §3.4)
   zoompan's `d=${clip.duration}` holds frame 0. `fps=${fps},zoompan=…:d=1`
   (`d=1` alone plays a 60 fps source at half speed, measured).
9. **Held keyframes land one frame late at 30 fps** — DONE 2026-10-07 (this
   change): picture keys end on the half frame, `keyframes.ts`
   (`tests/integration/keyframes.int.test.ts`, every frame at 24, 25 and
   30 fps, mutation-checked; `CLIPS.md` §3.2, `EFFECTS.md` §45). Was:
   (`CLIPS.md` §3.2)
   `toFixed(4)` of `frame/fps` puts a key at frame 5 on frame 6, for every
   key on a frame ≡ 2 (mod 3). Compare against the half-frame boundary
   instead.

Items 7–9 were added on 2026-10-05 as beta blockers (bugs in what ships
today, `CLIPS.md` §16.25). Their fixes, tests and render checks are
written in `CLIPS.md` §3.2–3.4 and built there, in step 0, before the beta
resumes; their 1.5 days are counted there.

**Tests.** Component tests for 1 and 3 (`tests/renderer/`), unit tests for
2, 4 and 5; each mutation-checked. 7–9: the render checks of `CLIPS.md`
§3.2–3.4.

**Built 2026-12-01** (items 1–3: `01cd4d5`, `cb76745`; item 4: `d1ed923`,
`0920c0c`, `baa41a0`; item 5: `06f7cd6`, `2b6829d`, `baa41a0`), **pushed
2026-12-02**; the session's design and its agents'. In the items' order:

1. **The Length box** (`Director.tsx` `lengthBoxHandlers`): each key
   changes only the box's own text; leaving the box, or Enter, gives the
   brief `adSecondsFrom(text)`: empty or not a number is none (the
   recipe's own length), anything else held to `LENGTH_MIN` 6 …
   `LENGTH_MAX` 90 and rounded to whole seconds. Escape puts back the
   brief's length and writes nothing. Its tooltip is `LENGTH_TITLE`, "From
   6 to 90 seconds". `tests/renderer/directorLeaveOut.test.ts` types "3"
   then "30" through the handlers and guards the one call site in the
   panel (a per-key clamp brought back there passed every earlier test, a
   critic's measurement).
2. **The Library is never cast.** Not `broughtBy` (the Clear sweeps delete
   an unused `broughtBy` asset) but a new mark, `MediaAsset.library?: true`
   (`src/shared/timeline.ts`), set by main's `'assets:place'` on everything
   it places: a Library sticker, prop or picture, an adjustment layer, a
   colour card, a title; a voice-over take goes through the same handler
   and is the person's own, so the store's `placeVoiceOver` takes the mark
   off. An older project is marked on `'project:open'` and
   `'project:recover'` by `markLibraryAssets`
   (`src/main/assets/libraryMark.ts`): an asset under one of `libraryRoots()`
   (`src/main/ipc.ts`: `assetsRoot()`, `bundledAssetsRoot()` (new in
   `src/main/assets/scan.ts`, the library that ships with the app, so a
   sticker placed from it before packs moved the library is still the
   app's), `userData/assets`, `userData/raster`, `userData/titles`), or
   one carrying a `matte`. The Director's pool (`poolOf`, `menu.ts`) and
   `isPhoto` (`shared/edit/photos.ts`) skip the mark, so Beat sync, One
   photo, the card ring, Film strip, Grid split and their counts skip it
   too. `tests/directorPool.test.ts`,
   `tests/integration/libraryPlace.int.test.ts` (open, recover, the shipped
   library).
3. **Leave out.** `MediaAsset.leaveOut?: true`, absent is in (an older
   project loads with everything in); the store's `setAssetLeftOut` is one
   undo step each way, none when already as asked, and putting back
   deletes the field. `buildSlots` casts `poolOf` less what is left out;
   the list still shows the row. Each row's button is `leaveOutSwitch`:
   "Leave out" (tooltip "Leave this out of the ad. It stays in your
   project.") or "Put back" ("Put this back in the ad"), with no pressed
   state, because the label flips; a left-out row is struck through and its
   note box disabled. The header is `inTheAdLine`, "N in the ad" or "N of M
   in the ad" (it said "N slots"). With everything left out, Direct is
   greyed and `ALL_LEFT_OUT_LINE` says why under the list, "Everything in
   your list is left out of the ad. Put one back to direct."; the store's
   own guard toasts `ALL_LEFT_OUT`, "Everything in the Director’s list is
   left out of the ad. Put one back first.". The Director only: Beat sync,
   Film strip, the card ring, One photo and Grid split are other tools.
   The "Uses:" line reads "your pictures below, in order, less any left
   out". **Render check**: `tests/integration/leaveOut.int.test.ts`, three
   plain colours with one left out and a yellow Library sticker in the
   pool, Direct with no model and no AI helper, through `bakeForExport` and
   `buildRenderPlan`; every frame read: none green or yellow, red and blue
   each on screen. A critic measured that a project saved now opens at
   `330d5f0` without harm; that older app would cast a left-out item and
   the sticker again.
4. **The recipe without a model** (`recipes/index.ts` `recipeForTone`):
   for every tone but urgent, the brief's own words first, whole words,
   case ignored, Latin only: a wedding (`looksLikeWedding`), then
   `PRODUCT_WORDS` (product, products, launch, launching, serum, lotion,
   skincare, gadget, device), then `FASHION_WORDS` (fashion, perfume,
   fragrance, collection, lookbook, outfit, outfits, apparel, couture,
   runway); without them the tone as before. An urgent tone keeps Energy
   whatever the words. "cream" and "bottle" were in the first list and
   left it in piece 1's fixes: in this niche they are colours ("cream and
   gold lehenga collection" is fashion). So premium with a fashion word is
   now Fashion / perfume, calm with a product word Product reveal; and
   `expectedRecipe` goes through `recipeForTone`, so an empty Length box's
   default follows the recipe even with a model on (a critic's reading;
   by the same critic, none of the ten eval fixtures changes recipe). The
   hint under Recipe on Auto is `RECIPE_AUTO_HINT`, "Chosen for the brief
   and the pictures; without a model, by the brief's words, then the tone
   (an urgent tone is always Energy).". `tests/directorRecipes.test.ts`.
5. **Plain words** (`src/shared/errorText.ts`, new and pure). `plainError`
   in order: `unwrapError` takes Electron's "Error invoking remote method
   '<channel>': " and any class name in front ("Error: ",
   "SidecarError: ") off, an empty text is `SOMETHING_WENT_WRONG`, and one
   of its own sentences comes back unchanged; then the AI helper by main's
   own sentences (not installed; needs an update; damaged; an install that
   failed, read before the next rule; could not start, or "(code 9009)" in
   main's form only, so a file named "IMG 9009.jpg" is not it; stopped; a
   part of it missing; too slow); a model answer that would not parse, was
   cut off or is not the shape asked; a model server's "The server returned
   N" by its status (401 or 403 the key, 404 the address or model, 429 or
   5xx busy, any other refused), never its body; a file that is not a
   project; then, read with the folders gone, no room on the disk, ffmpeg
   or ffprobe missing (any other program missing is the catch-all), no
   network (a name that did not resolve, a network down or unreachable,
   yt-dlp's and Windows' words for a lost connection), nothing answering
   (refused, reset, Node's bare "fetch failed", yt-dlp giving up after its
   retries; worded for a model on this computer as much as for a host
   online), a file gone, a file locked, too slow, a file ffprobe cannot
   read, a link yt-dlp refused, ffmpeg's own failure; then a line that
   reads as a sentence (one line, at most 240 characters, a word of three
   letters or more, no internal mark: a stack line, a code, a class name,
   braces, ffmpeg's name, a key shape, words the screen never shows such
   as "undefined" or "json") is main's own and kept as written, its folders
   gone; anything else is `SOMETHING_WENT_WRONG`, "Something went wrong.
   Try again; if it keeps happening, restart the app.", which never
   carries the raw text. `caughtError(err, where)` is `plainError` plus
   the raw text and stack in `console.error` under "[forge] <where>:", key
   shapes taken out first; the one place a caught error's raw text is
   written. `unwrapError` is for matching only ('Cancelled', the speech
   model's sentence), never shown. `withoutFolders` keeps an absolute
   path's last part (POSIX, `~/`, a drive letter, `\\server\`, `file://`,
   a scheme's path): an apostrophe between two letters stays inside a
   folder name ("O'Brien"), a path ending at a separator keeps its last
   folder's name. `withoutKeys` turns `sk-…`, `Bearer …` and `AIza…` runs
   into "[key]". `PLAIN_ERROR_SENTENCES` held 26 sentences at `baa41a0`
   (the security fixes added `PLAIN_FILE_NOT_LOCAL`, 27 at `cbf64db`;
   `docs/SECURITY.md` §6); among them
   `PLAIN_HELPER_NO_START` "The AI helper could not start. Repair or install
   it in Settings, then try again.", `PLAIN_NO_NETWORK` "The internet could
   not be reached. Check the connection, then try again." and
   `PLAIN_NO_ANSWER` "Nothing answered. If a model on this computer was
   asked, check that its server is running; otherwise check the internet
   connection. Then try again.", the longest. Brought through it: every
   caught error the store shows (`helperErrorText` is gone), App.tsx's
   save, open and recover, the EXPORT strip (a job's error at display; the
   tooltip ends "Open EXPORT to see the list."), the canvas bar, the
   reframe panel, the waveform, the catalogue, the packs, the grade, the
   recorder (`MIC_UNAVAILABLE` for the microphone), Direct's notes (a
   rejected plan: "The model's plan could not be used, so the standard cut
   was built. <sentence>"; the gate's and the eyes' notes name pictures,
   not slot ids), the graphics notes, the caption bake notice, the import
   notices, the AI helper row's failure line, and the model servers'
   reasons in Settings and the Director's header. The crash screen shows a
   plain line and no stack. **The guard**,
   `tests/renderer/plainErrors.test.ts`, walks the renderer's source (not
   the harness): a caught error's text (`.message`, `String(err)`,
   `${e}`, `err + ''`, `JSON.stringify(err)`) is read only on a console
   line or at two listed places with exact counts (`encodePool.ts` 2,
   `graphicEncodeWorker.ts` 2); no hand-made strip of Electron's wrapping;
   `unwrapError` never shown; every `.error` field main sends up as data,
   on a `notify(`, `set({` or `setError(` line, inside `plainError(` (at
   least 5 found); the model servers' reasons drawn through it (Settings 2,
   the Director 1); the EXPORT strip's `job.error` read 4 times, twice
   through it; the import notices' `${plainError(f.error)}` 3 times.
   **Main's dialogs** (`src/main/crashWords.ts`): `CRASH_TITLE` "The
   window closed unexpectedly", `CRASH_BODY` "Reopen the app. While a
   project has unsaved changes, the app keeps a copy of it every minute,
   and when it next opens it offers to bring that copy back. Changes from
   the last minute may be missing." (it said nothing was saved and to use
   Cmd+S); `PRELOAD_TITLE` "The app could not start", `PRELOAD_BODY` "Part
   of the app failed to load. Quit and reopen it; if this happens again,
   reinstall the app."; `BINARIES_TITLE` "The app cannot start its video
   engine", `BINARIES_BODY` "A part of the app that reads and writes video
   is missing. Reinstall the app."; the reason, exit code, preload path and
   missing binary's path go to the log, never the dialog. Nothing is
   offered back after a crash in the first minute or within 5 s of a save
   (`RECOVERY_MARGIN_MS`), which "may be missing" covers (a critic's
   reading). `render-process-gone` now also sets the menu state to
   `EMPTY_MENU_STATE`, so closing the dead window does not ask "Save?" (it
   waited on the dead page and never closed); after a reload the page sends
   the menu's state again (`App.tsx` calls `report()` when it mounts), so
   the question returns, settled by the session's reading. `main/queue.ts`
   logs a failed job, "[forge] job <id> failed:" with the raw error, on
   both failure paths and not on a cancel; the job's `error` stays raw in
   the data and is made plain where it is shown, so a failed export's real
   reason is in main's log and not on screen. `tests/errorText.test.ts`,
   `tests/crashWords.test.ts`, `tests/queue.test.ts`,
   `tests/renderer/errorBoundary.test.ts`.

### R3 — The copy rules, and one rating · half a day + 45 minutes — the rules DONE 2026-12-01 on the build side; the rating not done

**What is wrong.** spine@2 transliterated "Paradise Spice" into Telugu, put
one headline on two cards and wrote one CTA longer than its card allows
(eval/findings.md).

**The fix.** Three validator rules in `src/shared/director/validate2.ts`:
the brand is kept as written (the brief's product name appears verbatim
in any headline that mentions it, or the headline is dropped with a note);
no headline repeats another's text; a CTA over its card's capacity is cut
to the brief's CTA. Then `npm run eval:rate` once on the existing runs, so
`EVAL.md` carries one rating row before testers add theirs.

**Tests.** `tests/directorValidate2.test.ts` per rule, mutation-checked.

**The rules built 2026-12-01** (`d1ed923`, `0920c0c`), **pushed
2026-12-02**; the session's design and its agents', in the smallest form
that answers this entry, not the verbatim check above. Two rules in
`validate2.ts` and one in `compose.ts`, each note at path `$`, so the
store's `describeProblem` shows it as its words alone:

- **The name as typed** (`validateSpine2`'s new optional `brief`): a
  product typed with a Latin letter, and a hook (the first shot of role
  hook, else the first shot) that has a letter and no Latin letter, loses
  its line with `BRAND_SCRIPT_NOTE`, "The opening line did not keep the
  name as you typed it, so the ad opens without it."; a hook with no letter
  at all (a price, a year, a percentage, an emoji) stays (piece 1's fixes).
  Only the hook, and not a verbatim check: "AURA glows" passes, and so does
  a two-word brand with one word transliterated.
- **No line twice**: a headline whose `headlineKey` (NFKC, lower case,
  punctuation and symbols to spaces, spaces folded, combining marks KEPT,
  so an Indic vowel sign still tells two words apart) matches an earlier
  one's loses its line, with `REPEATED_HEADLINE_NOTE`, "A line was the
  same as an earlier one, so it shows once.". It runs after the name rule
  and for every caller.
- **A call to action too long for its card** (`composeAd`'s new optional
  `cta`, in compose.ts because only there is the card's time known): the
  card shows the brief's own call to action when that fits the card's
  capacity in graphemes, is not the same text and is not already a line on
  screen (a kept card whose line fits; a replaced one counts, so two long
  ones say it once), with `CTA_REPLACED_NOTE`, "The call to action was too
  long for its card, so it shows the brief's own."; otherwise the card is
  dropped as before. The card keeps the time the rhythm gave the longer
  line.

`settle2` passes the brief and its call to action to both its sites (the
model's answer and the standard cut); the other callers run without the
name and call-to-action rules. **Render check**:
`tests/integration/copyRules.int.test.ts` renders all three. **Not done:
the 45-minute blind rating**, `npm run eval:rate` then `npm run
eval:report`, which is yours; the ratings would be of September's copy,
from before these rules.

**Changed 2026-12-09** (`de76b36`, `bc39f2f`; the session's design and its
agents'), your "ill go with your recommendation" (the top block of
2026-12-09; `docs/PRODUCT.md` §7 item 2): **an empty Call to action is no
call to action.** "The brief's own" above was "Shop now" whenever the box
was empty (`DEFAULT_CTA`, now removed); `briefFor` (`run.ts`) keeps it
empty, so the replacement of a too-long call to action happens only with a
typed one (`compose.ts` needs a non-empty `cta`). A fourth rule in
`validateSpine2`, after the name rule and before "No line twice": with the
brief's `cta` empty or blank, every shot of role `cta` loses its headline
and punch word, silently, for the model's plan and the standard cut alike
(`settle2` passes the brief to both). A typed call to action is untouched.
`docs/LLM.md`, "Built — no call to action of its own", has the rest;
`tests/directorNoCta.test.ts`.

**R1, R2 and R3 together: what the session read, CI, and what is left**
(2026-12-02/03). The session checked and pushed day one on 2026-12-02. At
`baa41a0`: `npm run typecheck` exit 0; the full suite exit 0, Test Files
442 passed | 6 skipped (448), Tests 7345 passed | 67 skipped (7412); `npm
run build` exit 0. On the harness page in the Browser pane on the
development Mac (the harness's recipes and its stand-in bridge, not the
app): `__forgeCensus()` 1271 checked, 13 skipped, missing [];
`__forgeOverlapCheck()` on a fresh page per size, "110 states read at WxH,
0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways" at 1100×680,
1440×900 and 1920×1080; `__forgeBestClipsCheck()` ok, 45 cases;
`__forgeTileFileCheck()` ok, 77 checked, 19 steps; `__forgeLookCheck()` 15
of 15; `__forgeCaptionLooksCheck()` ok; `__forgeFoldoutCheck()` ok, 8
cases. Three pictures taken on that page went to you on 2026-12-03 (the
Director's list with one row left out, the no-beats note on its own line,
an error in plain words); you have not answered them. The session read the
diffs of `errorText.ts`, `main/index.ts`, `main/ipc.ts`, `main/queue.ts`,
`main/crashWords.ts`, `main/assets/libraryMark.ts` and
`main/assets/scan.ts` and judged them sound, and settled one agent's open
item by reading (the menu's state after a reload, item 5 above). Nothing
of day one was read in the real app: no ad directed, no clip left out, no
error provoked in `npm run dev` or an installed build, on either machine;
you have tried none of it. **CI** at `baa41a0`: run 46812375964,
`windows-latest` job 143225547310 success, `macos-15` job 143225547699
success. **Left open** (none closed by the security fixes that followed):

1. A stuck AI helper can still hold Direct, Grid split, Strip flashes, Beat
   sync and One photo for up to 300 s (main's `audio:beats` timeout): no
   check first that the helper can answer, as Clip it's `songBeats` has.
2. On a real model run the Director's problem line (`describeProblem`) can
   still show "shots[3].headline: …" or '"slot_06" is used twice'.
3. A local model server with no model loaded answers in words that mention
   the key (`PLAIN_SERVER_REFUSED`), or with `PLAIN_SERVER_NOT_FOUND`,
   which names the endpoint and the model; a sentence
   for it waits on LM Studio's real answer being read.
4. No render check leaves out a VIDEO clip (`leaveOut.int` uses pictures).
5. Yours: the name rule on a Telugu or Hindi wedding (the brief's product
   there is the couple's names, so names written in that script drop the
   hook).
6. Yours: the word lists that pick the recipe, and the rule that an urgent
   tone is always Energy ("engagement ring ad" is a wedding; "bridal" is
   not a wedding word).
7. Yours: whether the name rule stays in its smallest form (only the hook,
   not a verbatim check: "AURA glows" passes, and so does a two-word brand
   with one word transliterated; the stricter first-word-verbatim form would
   also drop studio-lumen's English hook).
8. Yours: whether Beat sync's reel, Film strip and the card ring should
   honour Leave out (today only the Director does; the builder recommended
   no).
9. One photo and Grid split silently skip a Library still that is
   selected, and use your first photo.
10. The recorder's toast "The take is kept at <full path>" still shows a
    folder path.
11. A file NAME holding a word such as "timeout" can still decide which
    plain sentence is shown.
12. The recovery bar still says "Forge has unsaved work" (R7 renames the
    app).
13. Placing a Library item reuses an asset by its name: your own photo
    named like a sticker is placed in its stead.
14. The other top-left surfaces (New Project, Shortcuts, Settings, full
    screen) and the Windows title bar have not been read on screen against
    the window buttons (`docs/WINDOW.md` §3.1's 2026-12-01 note).

Items 5 to 8, yours, are `CLIPS.md` §16.140-142 (5 and 7 together as
§16.140), each with what its answers cost.

Also open, from the agents' reports: Beat sync's and One photo's beats
lines go out in the info tone though nothing was built, and their older
"No beats found in that track" says nothing of what to do; PLAN.md §9's
other rows are still unit-only; the copy rules and the word lists change
what the eval measures, and no eval was run; main's argument checks
("Expected an asset path") still count as plain sentences and are shown
as written; no overlap state has many pictures and a long name; a status
not yet read (null) takes the "see the AI helper" lines, not the install
line (intended); `render-process-gone` with the reason `clean-exit` was not
read; R11's log file must forward the page's console and take folders and
key shapes out of every line (main's log now holds failed jobs with full
paths; 2026-12-03, later: both built, R11's first note). R2 item 5 has
no render check through the export path (piece 3's
fixer: nothing exported changes); its rendered checks are the static-markup
tests and the harness states. The builders' and fixers' mutation runners
(piece 1 F1-F8, piece 2 F1/F1b/F2-F8, piece 3 F1-F26, the group G1-G9) are
under `tests/output/_session-keep` on the development Mac, outside git;
piece 3's builder's runner has a stale M1 anchor (`\b9009\b` is gone).
Closed inside day one: the gate's slot ids on screen and the catch-all for
ffmpeg's and yt-dlp's failures (`2b6829d`), the network lost mid-download
read as a bad link (`baa41a0`); piece 3's fixer's doubt whether the census
row for `PLAIN_HELPER_NO_START` in `settings-open` still finds the bridge's
default helper status, by the session's census reading at `baa41a0`
(missing []).

### R4 — Beats without Python · three days

*(2026-12-08: the cheap route below was dropped by your decision (1) of
2026-12-01, the top block's "2026-12-01, later"; the first-run setup
screen, the entry after this one, took its place and is built. The full
route is `CLIPS.md` Step P, built 2026-10-14/16.)*

**What is wrong.** The installers ship no Python and nothing sets it up
(`src/main/sidecar/service.ts:26`), so no installed user gets beat cuts,
captions or depth — and the app spawns a bare `python3` at launch, which on a
Mac without the Command Line Tools may raise Apple's install dialog
(unverified; check it in R12). *(Both were true when written. Since
2026-10-14 a packaged app never starts a Python from PATH (`CLIPS.md` §3a.2),
so the dialog cannot come from the app; since 2026-10-16 the user installs
the AI helper's own Python from Settings, below.)*

**The fix, the cheap route.** A TypeScript beat tracker in
`src/main/audio/beats.ts`: decode to mono PCM with the bundled ffmpeg
(`-f f32le -ac 1 -ar 22050`), an onset envelope (spectral flux over an STFT
or a simple energy difference over 46 ms frames), a tempo estimate by
autocorrelation of the envelope between 60 and 180 BPM, beats by peak
picking on the envelope at that period, downbeats every four, sections from
energy changes over eight-bar windows. Behind the same `analyseBeats`
interface the sidecar answers, so the Director, the reel and the grid split
get it without change; the sidecar's answer wins when it is there.
Measured against the reference recordings in `docs/REFERENCES.md` (the
sidecar's beats are the oracle: within 70 ms on ≥ 80 % of beats, tempo
within 2 BPM).

**The full route** is `CLIPS.md` Step P (§3a): the app installs its own
Python pack under `userData` (estimated here at 5 to 10 days, 300 MB or more), and no Python
half ships in an installer before it. Decided 2026-10-05 (`SHEETS.md:806-809`,
`CLIPS.md` §16.25); it is built inside `CLIPS.md`, before the beta resumes.
Its plan is written in full in `CLIPS.md` §3a (2026-10-14): a
pinned CPython 3.14.8 and a hash-pinned wheel lock installed offline under
`userData/python/`, 170 MB to download on the Mac and 205 MB on Windows,
about 0.7 GB on disk, 9.5–13 days, with its decisions in
`CLIPS.md` §16.36–53 (all answered as recommended).

**Built 2026-10-14/16** (`CLIPS.md` §3a.1–§3a.7, three slices; `EFFECTS.md`
§57–59). One press in Settings → AI helper (Python) → **Install the AI
helper · 166 MB** on the Mac, **· 201 MB** on Windows (pack 2: hf-xet left
the lock), 636 / 685 MB on disk; its bar and X in EXPORT; Repair, Update,
Remove and Check again on the same row; every Python control greyed by its
own method, each "needs the AI helper" a pointer to that row; the speech
model its own press ("Get the speech model · 464 MB"; since 2026-11-20
one of three, each with its own sized press: §2's three items); the NSIS uninstaller
removing the pack. Installed for real on the dev Mac (53–58 s). **What the
exit still owes** (`CLIPS.md` §3a.9): CI's first run with the pack on both
runners (the next push); the clean Mac, from a DMG fetched through a
browser; and the Surface, in Windows Sandbox or a new account, with an
update and an uninstall. Those are R12's machines too.

**Whether the cheap route below is still wanted is yours.** It was written
before the pack: with the pack built it would serve only a user who has not
pressed Install, or whose machine has no pack (macOS 13, Windows on Arm),
where R1's even-grid fallback (not built yet) would land an ad without
beats.

**Tests.** `tests/beats.test.ts` on synthetic clicks at known tempos;
`tests/integration/beats.int.test.ts` against the reference recordings'
saved sidecar analyses; mutation: the period doubled.

### The first-run setup screen, in R4's cheap route's place · a day and a half — DONE 2026-12-08 on the build side

Your request of 2026-12-01 and the session's reading of it are the top
block's "2026-12-01, later", decision (1); its estimate, 1.5 days, is
counted there.

**Built 2026-12-08** (`dbc90d8`, `020e61a`; `48bacf0`), run A's third piece
and the whole review's fixes; the session's design and its agents';
pushed with `48bacf0`. Read on the harness page only (below, "What the
session read, 2026-12-08"); not seen in the development app or an
installed one.
- **When it opens** (`src/shared/setup.ts`, `SETUP_SETTING` `'setupSeen'`,
  `SETUP_VERSION` 1): at a window's start, once, when the window's own
  half of the settings file has no `setupSeen` that is a number at
  `SETUP_VERSION` or above (`setupSeen()`; the store's `checkSetup`, from
  `App.tsx`'s first render). Closing it in any way (Later, its X, Escape,
  or Settings opening) writes `setupSeen` = `SETUP_VERSION` through the
  existing `setSetting`: no channel of its own. A failed read of the
  settings keeps it shut; a settings file main could not parse reads as
  defaults, so that window shows the card once more, on purpose. A later
  build that adds a row raises `SETUP_VERSION`. The harness bridge and the
  fallback bridge start it seen, so a fresh harness page shows no card.
  Reopened from **Help > Set Up…** (`src/main/menu.ts`, `send('setup')`)
  and from Settings' last line, `Show the setup list` (`SETUP_REOPEN`);
  opening it closes Settings, and opening Settings closes it, as a close.
- **What it is** (`src/renderer/src/components/SetupScreen.tsx`): a card
  over a dimmed window, titled `Set up 3dit` (`SETUP_TITLE`), under it
  `All of this is optional, and nothing downloads until you press it.
  Help > Set Up… brings this list back.` (`SETUP_INTRO`), then five rows,
  each the component Settings or the Library already draws, split out of
  `SettingsPanel.tsx` and `PackList.tsx` rather than copied: (1) **AI
  helper (Python)** (`HelperStatusSection`: Install, Repair, Update,
  Remove and Check again, as in Settings); (2) **Speech model**, `For
  Transcribe, captions and Best clips from your own videos.`, then with the
  helper able to transcribe Settings' three models, each with its own
  sized press, else `Comes after the AI helper.` or `Not available on this
  computer.`; (3) **Asset library** (the Library's `PackRow`: its press,
  size, bar and X); (4) **Model servers** (`ModelServersSection`, Settings'
  own, the write-only key field included: the card holds no key field of
  its own); (5) **Subject finder**, `Used by depth moves on photos. Getting
  it now shortens the wait at the first one.` (`48bacf0`; it said "saves
  the wait", but the depth model still downloads at the first depth move),
  then `Get the subject finder · 109 MB`, or while it downloads `Getting the
  subject finder… N%` with an X (`Stop getting the subject finder`), or
  `On this computer.`, or, when the status ask failed, `Could not check for
  it just now. Close this list and open it again to try again.` Under the
  rows `Graphics, titles and effects are built in: nothing to download.`
  *(2026-12-09: now without "titles", the note below)*;
  at the foot `Downloads keep going after you close this.` and **Later**.
  Nothing downloads without a press: opening it asks only statuses (the
  packs' local listing, the speech models, the subject finder, the model
  servers), and closing it cancels nothing. The header's X
  (`Close the setup list`), Later and Escape all close it; a press on the
  scrim does nothing.
- **Its failure line** (`020e61a`, store `setupNotice`): the newest error
  raised while the card is open, drawn as a red line above the foot
  (`role="alert"`, at most three lines), since a toast would sit under the
  card's scrim; a subject finder press that ends without the model says
  `The subject finder could not be downloaded`
  (`SUBJECT_MODEL_NOT_DOWNLOADED`, `src/shared/subjectModel.ts`).
- **Its keys** (`020e61a`): a capture-phase listener on the window,
  `setupStops(key, target, card, covered)`, stops any key but Escape
  pressed outside the card while it is on top, before the editor's
  shortcuts see it, and gives the card the focus back, so Space, S and the
  arrows do not play, split or move the playhead under it; keys inside the
  card stop at the card, Escape excepted. While a card App draws over it is
  open (`covered`: Keyboard Shortcuts, Report a Problem, New project), it
  lets every key go, Escape included, so one Escape closes only the card
  on top. `App.tsx` draws it before the Shortcuts and Report cards, which
  share its `z-[60]`, so Help's cards open over it; New project is
  `z-[70]`. Native menu accelerators do not pass through the page's keys,
  so they still act under it, as under Settings and the Report card.
- **The subject finder's door in main** (`src/main/ipc.ts`, inside
  `registerIpc`; `src/shared/subjectModel.ts`): `depth:subjectModel` takes
  nothing, `{}` or `{ download: boolean }`, refuses any other key or a
  non-boolean (`subjectModelRequest`), and fetches only on `download`
  exactly `true`, one shared fetch at a time; `depth:subjectModelCancel`
  takes nothing and aborts the fetch in flight; main sends
  `depth:subjectModelProgress`. The fetch is the AI helper's own
  (`vision.salientModel`, `sidecar/forge_sidecar/capabilities/salient.py`):
  `onnx-community/BiRefNet_lite-ONNX`, file `onnx/model_fp16.onnx`
  (`MODEL_BYTES` 114,538,221) at depth's pinned `MATTE_REVISION`, from
  huggingface.co, which redirects to its `*.hf.co` store; the status ask is
  a look in the local cache. The bridge's methods: `subjectModel`,
  `cancelSubjectModel`, `onSubjectModelProgress`.
- **The store**: `setupOpen`, `setupNotice`, `subjectModel`,
  `subjectFetch`, `subjectAskFailed`; `setSetupOpen`, `checkSetup`,
  `closeSetup` (which forgets the subject finder's status and the failure
  line, so each opening asks again; a fetch still running keeps its own
  state), `refreshSubjectModel`, `getSubjectModel`, `cancelSubjectModel`.
- **Opening by itself runs Settings' model-server check once**
  (`ModelServersSection`'s own refresh, `directorStatus` in
  `src/main/director.ts`): Ollama's model list at its address (by default
  this computer's), and the OpenAI-shaped server's at its address
  (`DEFAULT_OPENAI`, this computer's `http://127.0.0.1:1234/v1`, by
  default; a hosted address only with a key the key rule lets go), with
  its key if the key's rule lets it go. The session
  kept it (a fresh install has nothing saved; it is Settings' own check).
- **Tests**: `tests/setupScreen.test.ts` (the card holds no key field, no
  bridge call, no console, no request or link of its own; its words are
  `setup.ts`'s constants; its shape at the smallest window; App's mount
  before the cards Help opens; Help > Set Up… and the foot line through
  the store); `tests/renderer/setupScreen.test.tsx` (when it opens and
  what records it, opening asks only statuses, closing cancels nothing and
  runs every cleanup, the subject finder's press, the failure line, the
  key guard with and without a card over it, Settings' helper section in
  its old order); `tests/subjectModelIpc.test.ts` (the payload rule, the
  one shared fetch, the X, the preload); `tests/renderer/bridgeMethods.test.ts`,
  `tests/renderer/overlapCheckWiring.test.ts`, `tests/fullScreen.test.ts`,
  `tests/uiCensus.test.ts` (the census rows). The fixer's 21 mutations,
  each caught.

**Changed 2026-12-09** (`a5282d3`; the session's design and its agents'),
your "ill go with your recommendation" (the top block of 2026-12-09;
`docs/PRODUCT.md` §7 item 9): the line under the rows, `SETUP_BUILT_IN`
(`src/shared/setup.ts`), is `Graphics and effects are built in: nothing
to download.`: the 50 title templates come with the asset library, whose
row above lists them. `docs/TESTERS.md`'s bold quote of it changed with it
(`tests/testersGuide.test.ts`). The rows, their order and `SETUP_VERSION`
are unchanged, so the card does not open again for a window that has seen
it.

### R5 — Portrait phone media · a day and a half

**DONE 2026-10-08** (built in `CLIPS.md` §3.1): the probe reads the display
matrix and swaps the sides (`src/shared/media.ts` `uprightSize`,
`src/main/ffmpeg/probe.ts`), and a still tagged with an EXIF orientation is
turned into the converted cache at import, `source` kept
(`src/main/imports.ts`) — `tests/integration/rotation.int.test.ts`,
mutation-checked; a 9:16 export of a 90° clip, a 4K clip tagged 270 and an
orientation-6 photo went from 83.7 / 80.3 / 99.4 mean levels off the upright
picture to 0.39 / 0.30 / 0.48; the 2018 build is the next push's Windows CI;
`EFFECTS.md` §49. Was:

**What is wrong.** The probe ignores the rotation matrix
(`src/main/ffmpeg/probe.ts:70`): a rotated phone clip probes 320×180 and
decodes 180×320, so the pool size, the fill decisions and the preview crop
use swapped sides. Phone JPEGs have the same problem: the bundled ffmpeg
ignores EXIF orientation (measured: an orientation-6 JPEG renders unturned)
while the preview's `<img>` shows it upright — a portrait photo exports on
its side. Only AVIF and HEIC go through sharp's `rotate()`
(`src/main/imports.ts:33`).

**The fix.** The probe reads `side_data_list` rotation and swaps the sides;
tagged JPEGs are turned at import the way AVIF is (sharp `rotate()` into the
converted cache, `MediaAsset.source` kept — the AVIF path already does this).
The moments' footage pre-pass already measures the frame that arrives
(EFFECTS.md §36), so it needs nothing.

**Tests.** `tests/integration/rotation.int.test.ts`: a clip tagged
`rotate=90` and an orientation-6 JPEG, each rendered on both ffmpegs (CI is
the Windows one); the frame's shape is the upright one. Mutation: the probe
ignores the matrix.

### R6 — The library pack's fonts and licences · half a day — DONE 2026-12-08 on the build side

**What is wrong.** The published pack ships Arial, Verdana, Impact, Comic
Sans, Georgia, Futura, Copperplate and other system fonts that ASSETS.md
says are referenced, not shipped; three personal-use or demo fonts, in an
app that makes commercial ads; and no OFL texts for the Google fonts.

**The fix.** `scripts/build-pack.mjs` excludes them, adds the licence texts,
republishes as pack v2, updates the sha256 the app checks. And a rule in
PACKAGING.md: never pack an installer on this Mac — `extraResources` copies
the whole local `assets/` into it.

**Tests.** A test over the pack manifest: no font outside the allow-list, a
licence file beside every family.

*(2026-12-03, later: work added to R6, by the session's folding. In an
installed build libass's fonts folder is `resources/assets/fonts`
(`src/main/fontsDir.ts`: `process.resourcesPath` when packaged, the app's
folder whether or not a pack is installed), where a CI-built installer
ships only the two Noto faces, while the catalogue, the preview and the
canvas bake read the pack under `userData` once one is installed. So on a
beta machine the faces libass finds in development (Pop's Anton, Bold
centre's Bebas Neue, Paytone One) may burn in a fallback face. Found by
the caption faces' builder and both critics, confirmed by the session
reading `src/main/fontsDir.ts`; not built and not measured on an
installed build. The two ways and what each costs are `CLIPS.md`
§16.152; the beta.2 list's "A pack's faces never reach libass" (R14) is
the same gap, found 2026-10-29. The session's estimate: half a day, on
top of R6's half day. It needs a reading on an installed build (the top
block's try 11).)*

**Built 2026-12-08** (`83a5747`, `cbd600e`, `21cb5d4`), run B's first
piece; the session's design and its agents'; pushed with `81aab0a`.
Nothing of it has been read on an installed build.
- **The folder libass is handed** (`src/main/libassFonts.ts`
  `libassFontsDir()`, returned by `prepareCaptions` in
  `src/main/captions.ts`, the one value that reaches the plan's
  `fontsdir` through `escapeFilterPath` as before), in order: (1)
  `FORGE_FONTS_DIR`; (2) the app's own folder (`fontsDir()`) when
  `FORGE_ASSETS_DIR` is set; (3) `<userData>/assets/library/fonts` when
  the library pack's receipt says it is installed (`installedVersion
  ('library')` not null) AND that folder holds at least one face (a
  `FONT_EXT` file) at its top, so an empty or licence-only folder falls
  through (`21cb5d4`); (4) else `fontsDir()`, as before. A failed read
  falls through and logs nothing. `fontsDir()` itself is unchanged (the
  scan still lists the app's two Noto faces from it). The path is main's
  own (userData plus fixed names), nothing from the page or a project.
  `tests/libassFontsDir.test.ts` (each rung, a receipt with no folder or a
  file in its place, a folder with no receipt, an empty folder).
- **The render check** (`tests/integration/libassPackFonts.int.test.ts`,
  both CI runners): a stand-in userData named `O'Brien user data` (a space
  and an apostrophe; a drive letter too on the runner) holding the receipt
  and the tracked Noto Sans Devanagari face in `library/fonts`; a caption
  track in that face with digit-only words, on the libass route; the same
  `.ass` burned with the pack's folder, the app's folder and an empty one.
  Read on the development Mac (the builder's and the fixer's): pack against
  app folder 0 pixels differing, pack against empty folder 17,258 (libass
  fell back to Helvetica). Read on CI at `81aab0a` (`windows-latest`, the
  2018 ffmpeg, its notice "libass pack fonts: the readings"): pack against
  app folder 0, pack against empty folder 19036, the empty folder's face
  ArialMT; `macos-15`'s notice: 0 and 17258. So the Windows libass reads a
  face from the pack's folder through a path with a drive letter, a space
  and an apostrophe.
- **The pack's fonts** (`src/shared/assets/packFonts.ts`, which imports
  nothing): `PACK_FONTS`, 47 faces, each `{ file, licence, licenceFile }`,
  46 `OFL-1.1` and 1 `Apache-2.0` (Permanent Marker): the library's 45
  freely licensed faces and the app's two Noto faces; the builder
  classified each from its own name table (id 13 the licence words, id 0
  the copyright line), and a critic re-derived the same 47.
  `packFontProblems(members, bytes?)` names a font not directly in
  `fonts/`, a font not on the list, a listed font without its licence text
  beside it, and, given the bytes (the scripts always give them), a member
  whose first bytes are a font's whatever its extension
  (`looksLikeFontBytes`: `00 01 00 00`, `OTTO`, `true`, `typ1`, `ttcf`,
  `wOFF`, `wOF2`, `%!PS`, `0x80 0x01`) and a licence text that is not the
  committed one byte for byte (`21cb5d4`).
- **The licence texts**: 45 under `scripts/library-pack/licences/`, one per
  family stem (`OFL-<stem>.txt`, `Apache-PermanentMarker.txt`), each opening
  with the face's own copyright line; the OFL body is the committed
  `assets/fonts/OFL-NotoSansDevanagari.txt`'s, the Apache text the one in
  `node_modules/typescript`. Nothing was downloaded.
- **The scripts**: `scripts/stage-library.mjs` (new) stages the library's
  tree with only the listed faces and their licences in `fonts/`, and
  `color`, `transitions`, `titles`, `props_3d` and `sfxx` as pack v1 has
  them, `sfxx/cinematic` left out (its credits are not settled); it refuses
  a listed face missing from the source and an output folder inside the
  source, empties only a folder it staged itself, and runs
  `packFontProblems` on its own result. `scripts/build-pack.mjs` refuses,
  before writing anything, a pack holding an unlisted face, a face without
  its licence, a face in a subfolder, a licence text that differs from the
  committed one, or a "font" judged by its first bytes; a pack with no
  font (stickers, sounds) is unaffected. The raw `assets/` of the
  development Mac is refused with 88 problems (the builder's reading,
  again the fixer's).
- **The sticker pick** (`src/shared/assets/pickList.ts`: `parsePickList`,
  `isPicked`, `unknownPicks`; `scripts/build-stickers.mjs --pick <file>`,
  `--dry-run`): one `<category folder>/<vault file name>` a line; a pick
  builds ONLY the categories it names and leaves every other pack folder,
  `sfx-meme-sounds` included, untouched (`21cb5d4`); no list builds every
  clip as before; an empty list, a name matching no clip, or `--pick` with
  no file after it stops the build; picks are checked against the whole
  vault. `--dry-run` prints the selection and writes nothing. Your pick
  list does not exist yet.
- **The installer**: `electron-builder.yml`'s `assets` entry in
  `extraResources` lets through only the four tracked files
  (`fonts/NotoSansDevanagari-Regular.ttf`, `fonts/NotoSansTelugu-Regular.ttf`,
  `fonts/OFL-NotoSansDevanagari.txt`, `fonts/OFL-NotoSansTelugu.txt`), so an
  installer packed on a machine holding the library no longer carries it;
  `tests/packaging.test.ts` judges it with electron-builder's own matcher
  (every `git ls-files assets` file ships, nothing else on the disk does).
  *(2026-12-24: from 0.1.0-beta.2 also the app's own 78 props,
  `assets/app_props/*.png`, `16eaaf8`; `docs/PACKAGING.md`.)*
- **The 43 faces left out** (`tests/packFonts.test.ts` `NOT_SHIPPABLE`
  names all 43, so a CI runner without the library catches one added to
  the list): the system or proprietary faces of ten families (Arial Black,
  Arial Bold, Comic Sans MS Bold, Courier New Bold, Georgia Bold, Impact,
  Tahoma Bold, Trebuchet MS Bold Italic, Verdana Bold, `Copperplate.ttc`,
  `Futura.ttc`: eleven files); the nineteen whose name tables the builder
  could not classify (`Brew Today.otf`, `Brew Today HW.otf`, `Chalcker.ttf`,
  `Cinbrows.ttf`, `Copperplate.ttc`, `Emoria Brush.otf`, `Emoria Brush.ttf`,
  `Fruity Kiwi.otf`, `Futura.ttc`, `Kids Rainy.otf`, `Loop Line.otf`,
  `Salted Fries.otf`, `Snasm Lt.otf`, `Snasm Lt It.otf`,
  `Super Bouncer.ttf`, `Super Stamped.ttf`, `Taste Bread.otf`,
  `Taste Bread HD.otf`, `Blize.ttf`; the two Apple faces are in both
  lists); and fifteen personal-use, demo or commercial faces by their own
  name tables (`Anak Cakep` .otf and .ttf, `Blade Knight` Italic and
  Regular, `Dunker_PERSONAL_USE_ONLY`, `ERFNeot-Black`, `Faster Break`,
  `FirstEncounter_PERSONAL_USE_ONLY`, `Gridbox`, `Impact Label SWL` and its
  Reversed, `Matcha Mint` .otf and .ttf, `Mooligat Demo`, `Robocode`). No
  caption style, look, graphics style or paper look names an excluded face
  (`tests/packFonts.test.ts`, by membership); Georgia and Courier New are
  drawn by name as system faces.
- *(Done later on 2026-12-08, on your "yes go ahead": v2 was uploaded as
  release `assets-v2` on `spyki-a/forge-assets`; the session fetched it with
  no credentials, 54,609,954 bytes and the same sha256;
  `BUILT_IN_MANIFEST`'s library record now names v2 and both sizes in
  `docs/TESTERS.md` read 52 MB. `assets-v1` is still up: whether it comes
  down is your choice.)*
- **Pack v2, built on the development Mac only, NOT uploaded**:
  `dist/assets-v2/library.tar.gz`, 54,609,954 bytes, sha256
  `63a1055f70a44bcfaf0b59f93f863a9f0350d33dcabe5619e36d7438ef0251d0`,
  summary "47 fonts, 412 transitions, 1,239 emoji, 50 titles, 23 sounds";
  1,822 members (the builder's count); the builder found its 1,730
  non-font members byte for byte v1's; the fixer rebuilt it from a fresh
  stage with `21cb5d4`'s checks to the same sha. `BUILT_IN_MANIFEST`
  (`src/shared/assets/pack.ts`) still names v1 (59,684,563 bytes, "88
  fonts, …"), which is public on `spyki-a/forge-assets` and holds the
  excluded faces. The order before a tag (the session's): your upload of v2
  as `assets-v2`; an unauthenticated fetch, its bytes and sha checked; the
  manifest's library record moved to v2; both "57 MB" in `docs/TESTERS.md`
  to 52 MB (`tests/testersGuide.test.ts` fails until both change); then
  your choice whether `assets-v1` comes down. Until the manifest moves, a
  machine with v1 hands libass v1's folder, which has no Noto face, so a
  failed or empty bake of a Hindi or Telugu track (the libass fallback)
  finds no Noto there (unmeasured on Windows; v2 carries them).
- **Tests**: `tests/libassFontsDir.test.ts`,
  `tests/integration/libassPackFonts.int.test.ts`, `tests/packFonts.test.ts`
  (the list by membership, every licence text, the rule function,
  build-pack's refusals, staging), `tests/stickerPick.test.ts` (a real
  build, not only a dry run, since `21cb5d4`), `tests/packaging.test.ts`
  (the assets matcher); `tests/integration/assetPackInstall.int.test.ts`
  gives its made-up face the licence build-pack now requires. The
  builder's 24 mutations and the fixer's 11, each caught.

**Changed 2026-12-08** (`d41a826`, `3cc4b98`; the session's design and its
agents'), your words of that day (the top block of 2026-12-08/09): the
packs no longer come from GitHub.
- **The addresses**: all twelve `url`s in `BUILT_IN_MANIFEST`
  (`src/shared/assets/pack.ts`) are
  `https://downloads.3dit.meme/packs/<release>/<file>`:
  `packs/assets-v2/library.tar.gz` for the library and
  `packs/stickers-v1/<the same file name>` for the eleven others. No id,
  name, summary, version, sha256 or size changed. The files are the same
  ones GitHub held, uploaded to your storage by the session on 2026-12-08
  and each downloaded back with its size and sha256 equal; read again on
  2026-12-09 at these addresses, each 200 directly with no redirect (the
  top block). `tests/assetPackAddresses.test.ts` holds the twelve records
  and the address's form (https, the exact host, under `/packs/`, no user,
  port, query or fragment, the same file name, no "github").
- **The fetch** (`src/main/assets/packs.ts`): one `PACK_REQUEST`,
  `{ redirect: 'error', credentials: 'omit' }`, on the pack's download and
  on the list's refresh. A redirect was followed to any host until then,
  because GitHub answers a release asset with one; now it is refused, so a
  redirect rule on the storage would turn every Get into the no-answer
  sentence. The read stops past the manifest's `bytes`, and what was read
  then fails the checksum sentence; an answer with no body to stream is
  refused with "<name> could not be fetched (<status>)" (`3cc4b98`), never
  read whole some other way. The checksum still decides what is unpacked;
  no new sentence. The refresh asks `manifest.json` beside the library's
  archive (`manifestAddress()`, today
  `https://downloads.3dit.meme/packs/assets-v2/manifest.json`, 404 on
  2026-12-09, so the built-in list stands). *(2026-12-16: no longer.
  Since `2e72e1b` the refresh reads only the release file
  `https://downloads.3dit.meme/packs/released.json`, and
  `manifestAddress()` is gone; see the top block of 2026-12-11/16.)*
- **A pack installed from GitHub still reads as installed**: the receipt
  under `userData/assets/.packs/<id>.json` is keyed by id and holds no
  address, and `packState` compares only its `version` with the pack's
  (`tests/assetPackFetch.test.ts`, with receipts shaped as before
  2026-12-08; not read in a real app).
- **`spyki-a/forge-assets`**: `assets-v1` is still public there (with the
  faces the project may not hand on) beside `assets-v2`; the app at
  `d41a826` or later names neither, and a build before it still fetches
  from there. Whether `assets-v1` comes down is yours.

**Changed 2026-12-09** (`6287217`, `11d7b96`; the session's design and its
agents'), your "ill go with your recommendation" (the top block of
2026-12-09; `docs/PRODUCT.md` §7 item 8): **a caption look whose font comes
with the library now says so.** `LOOK_FONT_NEEDS_LIBRARY`
(`src/shared/captions/libraryFonts.ts`), "This look’s font comes with the
asset library. Until you get it, captions may use another font.", drawn by
`LibraryFontLine.tsx` in the two places a look is chosen: under OUTPUT's
Looks row while captions are on (`lookFamilies` of the style and its
looks), and on Best clips' Captions list (`choiceFamilies`, as Clip it's
step 4 would write the choice). `needsLibraryFont` is true only for a
family the library pack carries (`PACK_FONTS` through the catalogue's own
`fontFamilyFromFilename`) that the catalogue's font families lack, so no
system face and no face outside the pack claims the library; nothing
while the catalogue is unread. The catalogue is the page's own
`useCatalog` state, which a pack install rescans, so the line goes once
the library is in; no channel. "May", not "will" (`11d7b96`): the page
cannot tell a face installed in the system, and whether such a face is
drawn by the preview and by libass was not measured. Not read on an
installed build. `tests/renderer/libraryFontLine.test.tsx`.

### R7 — Name, app id, icon, version · half a day — DONE 2026-12-08 on the build side

`electron-builder.yml:29` still says `Forge` with a placeholder appId, and
`userData` follows the name — renaming after the beta strands every tester's
settings, packs and autosaves. Version 1.0.0 should read as a beta
(`0.9.0-beta.1`). Decide the name; then the id, the icon (both platforms'
formats) and the version in one commit, with `PACKAGING.md` updated.

*(2026-12-03, later: the update notice waits on R7. Its bar and the
recovery bar take the name from `APP_NAME` in `src/shared/appName.ts`,
`'Forge'` today, held equal to `electron-builder.yml`'s `productName` by
`tests/appName.test.ts`, so the rename changes both or that test fails;
and the app's version, `1.0.0` in `package.json`, is newer than any
`0.x`, so no notice can show until R7 sets `0.1.0-beta.1` (the top
block's decision (2) of 2026-12-01).)*

**Built 2026-12-08** (`671c820`, `f544f4e`), run A's second piece, on
your decision of 2026-12-01 ("yes the blue icon beta 0.1 your pick");
the session's design and its agents'; pushed with `48bacf0`. Nothing of
it has been seen on an installed build.
- **`electron-builder.yml`**: `appId: meme.threedit.app` (permanent once a
  tester installs: the Mac's bundle id, and the Windows installer's product
  id through a UUID made from it; a new id makes 3dit a new product beside
  the old Forge); `productName: 3dit`; `extraMetadata: productName: 3dit`,
  which electron-builder writes into the packaged `package.json` (its file
  transformer, the only route), so the installed app is named 3dit and
  keeps its data in a `3dit` folder (`~/Library/Application Support/3dit`,
  `%APPDATA%\3dit`), while development, reading the repository's own
  `package.json` (name `forge`, no `productName`), keeps its `forge`
  folder: nothing moves anyone's data. The old installed Forge used the
  same `forge` folder as development; 3dit does not. `copyright:
  Copyright © 2026 3dit` (`f544f4e`); `icon: build/icon.png`; the artifact
  names `${productName}-${version}-windows-${arch}.${ext}` and
  `${productName}-${version}-mac-${arch}.${ext}`, so
  `3dit-0.1.0-beta.1-windows-x64.exe` and `3dit-0.1.0-beta.1-mac-arm64.dmg`;
  the microphone's line `3dit records voice-overs from your microphone into
  your edit.`
- **`package.json`**: `version` `0.1.0-beta.1` (the lock's two fields with
  it, by hand), `name` still `forge`, description and author `3dit`.
- **On screen** every name comes from `APP_NAME` = `'3dit'`
  (`src/shared/appName.ts`): the window's title (`index.html`), the Mac's
  app menu (was `app.getName()`, "forge" in development; its About, Hide
  and Quit still read "forge" in development only), the microphone's
  refusal (`MIC_NOT_ALLOWED`), the bridge's and the AI helper's refusals,
  the Open and Save filter `3dit project` (the `.forge` extension stays),
  the project file's sentences, the `.cube` header. Two console lines lost
  the old name (`The window crashed while rendering:`, `The preload bridge
  did not load; …`), since a log line is read in the Report card.
- **The icon**: `build/icon.svg`, the blue icon you chose on 2026-09-27;
  `scripts/render-icon.mjs` draws `build/icon.png` (1024 px, RGBA) from it
  with sharp, replacing the orange placeholder; electron-builder makes the
  icns and the ico from it at pack time. The Mac's own margin is R8's.
- **The uninstaller** (`build/installer.nsh`): removes only
  `$APPDATA\${PRODUCT_NAME}\python`, `%APPDATA%\3dit\python`, and nothing
  else of userData, not on an update. The builder's second `RMDir` under
  `${APP_PACKAGE_NAME}` was removed by the fixer: since R7 that name
  (`forge`) is development's folder and the old installed Forge's, so
  uninstalling 3dit would have taken the old Forge's pack.
  `tests/packaging.test.ts` pins one `RMDir` and no `APP_PACKAGE_NAME`.
- **Windows' version numbers**: the product version is `0.1.0.0` for every
  `0.1.0-beta.N`; the exe's file version comes from resedit splitting the
  version string, `0.1.0-beta.1` → `0.1.0.1`, and the release `0.1.0` →
  `0.1.0.0`, below its betas. Nothing compares them today; both pinned in
  `tests/packaging.test.ts`.
- **Tests**: `tests/appName.test.ts` flags `APP_NAME` unequal to the yml's
  `productName` or `extraMetadata.productName`, a `productName` in
  `package.json`, the window's title or the Mac menu, and any bare "Forge"
  on a non-comment line under `src/` outside the harness (JSX text
  included, since `f544f4e`; its allow list is empty and pinned empty);
  `tests/appVersion.test.ts` flags a version the update notice cannot read
  or tag, a next beta or release that would show no notice, a notice for
  the app's own version, and a lock file that disagrees;
  `tests/appIcon.test.ts` (1024 px, the SVG's colours at sampled points,
  equal to a fresh render); `tests/packaging.test.ts` (electron-builder's
  own transformer writing `productName` 3dit and `name` forge, its schema,
  its icon candidates, the Windows versions, the artifact names). The
  fixer's eight mutation cases: seven caught, and the right bump to
  beta.2 passing.

### R8 — macOS opens · half a day, or days — DONE 2026-12-08 on the build side

`identity: null` (`electron-builder.yml:101`) skips signing, and a
downloaded unsigned arm64 app will say "damaged". Minimum: ad-hoc signing
(`identity: '-'`) plus the microphone entitlement in the entitlements file
(the hardened runtime blocks voice-over without it) and a tested "Open
Anyway" route in the guide. Proper: Developer ID and notarisation, $99 a
year, your call. No DMG has ever been installed on a Mac — R12 does that.

**Built 2026-12-08** (`0e167f5`, `76599e8`), run B's second piece, the
minimum route: no Apple Developer ID and no notarisation (the fee stays
deferred, your decision of 2026-09-27); the session's design and its
agents'; pushed with `81aab0a`. **No installer has been built from it:
the signing itself has never run.**
- **`electron-builder.yml`'s `mac` block**: `identity: '-'` (ad hoc,
  quoted), `hardenedRuntime: true`, `gatekeeperAssess: false`, and ONE
  file, `build/entitlements.mac.plist`, as both `entitlements` and
  `entitlementsInherit`, so the app and every helper and binary inside it
  (ffmpeg, sharp) get the same four keys. The DMG itself stays unsigned
  (`dmg.sign` unset); `publish: null` is unchanged. The builder (26.15.3)
  first looks in the keychain for a certificate whose line contains `-`
  and goes ad hoc only if none; the CI check below wants
  `Signature=adhoc`, which catches the other case (`76599e8`'s comment).
- **`build/entitlements.mac.plist`**, four keys, each `<true/>`:
  `com.apple.security.cs.allow-jit` and
  `com.apple.security.cs.allow-unsigned-executable-memory` (electron-builder's
  own template; V8 needs the JIT keys), `com.apple.security.cs.disable-library-validation`
  (the template's third: under the hardened runtime with an ad-hoc
  signature dyld refuses Electron Framework without it, "different Team
  IDs", the builder's measurement on Electron 44.12.1 on the development
  Mac, exit 134 with it set false), and
  `com.apple.security.device.audio-input` (the microphone: the hardened
  runtime refuses the device without it). No camera, no App Sandbox, no
  network key.
- **`scripts/check-mac-signature.sh`**, run by CI's package job on the
  Mac leg after `npm run pack:mac` and before the upload ("Check the Mac
  app's signature, and that it starts", `if: runner.os == 'macOS'`), in
  order: `codesign --verify --deep --strict`; `Signature=adhoc`; `runtime`
  among the CodeDirectory flags; on the app AND each helper app in
  `Contents/Frameworks/*.app`, each of the four keys followed by `<true/>`
  (`76599e8`; no helper at all is a failure); the signed binary started in
  node mode (`ELECTRON_RUN_AS_NODE=1`), saying the expected Electron
  version. Each failure is an `::error::` annotation. The start shows
  that the signed binary runs, not that a window opens or the microphone
  records; and it catches a missing `disable-library-validation` only on
  a Mac that enforces library validation (the development Mac, measured
  by the test: exit 134, "different Team IDs"). The `macos-15` CI runner
  does not enforce it (measured, run 48184928230, below), so on CI the
  entitlement check (each key present and true, on the app and each
  helper) is what holds that key; a real download on your Mac is what
  settles it (R12).
- **`tests/integration/macSignatureCheck.int.test.ts`** (10 cases, macOS
  only) runs that script on signed APFS clones of Electron's own app: the
  right signature passes; no runtime, `audio-input` missing or `<false/>`,
  a helper re-signed without it, library validation on, an unsigned copy,
  a non-ad-hoc signature (a stand-in `codesign`) and a wrong version each
  fail at their own check; it holds the script's list equal to the plist.
  CI's first run of it (`81aab0a`, `macos-15`) failed nine of its ten
  cases because `npm ci` had left Electron's binary out on the runner, and
  the session's `252e8f9` fetches it before the suite (`docs/REFERENCES.md`,
  the CI part). At `252e8f9` (run 48184928230, read by the session) nine
  of the ten passed on `macos-15`; the tenth, library validation on with
  the entitlement check blinded on purpose so only the start can catch it,
  STARTED on the runner and failed its assertion at line 158,
  `expect(hidden.status).toBe(1)`: "expected +0 to be 1". On the
  development Mac the same case is refused at the start. Why the runner
  differs was not measured at that run. The session's second fix, `25aedcc` (pushed
  2026-12-08, in `main`, not on this record's branch), asserts that
  refusal only off CI; its CI reading was not in at the time of this
  record.
  Read later the same day: at `25aedcc` CI was green on both runners
  (`windows-latest` job 147910956346, `macos-15` job 147910956908; the
  installer and draft release jobs skipped), the first macOS pass since
  `e866905`. The Mac job's notice "mac signature: the start with library
  validation on" reads "NOT refused (the script's exit 0); System Integrity
  Protection status: disabled.": so it is measured that the `macos-15`
  runner has System Integrity Protection off and starts an app whose library
  validation is on, which the development Mac (protection on) refuses.
- **The Mac's icon** (the session's addition, from run A's open item):
  `build/icon-mac.png`, the same art from `build/icon.svg` drawn at 824 px
  in a clear 1024 square (Apple's grid), by `scripts/render-icon.mjs`
  (`MAC_ART_SIZE`, `renderMacIcon`), named by `mac.icon`; Windows and the
  top-level `icon` keep the full square. `tests/appIcon.test.ts` (no
  pixel in the 100 px margin that is not fully clear, the same art, equal
  to a fresh render).
- **One taskbar button on Windows** (the session's addition):
  `src/shared/appId.ts` `APP_ID` `'meme.threedit.app'` and
  `appUserModelId(platform, packaged)`, which answers the id only on
  `win32` in an installed build; `src/main/index.ts` calls
  `app.setAppUserModelId` with it once, at the top, before any window, so
  a start from a pinned shortcut (electron-builder's installer stamps the
  app id on the shortcuts) groups under one button. Development is
  unchanged. `tests/appUserModelId.test.ts` holds `APP_ID` equal to the
  yml's `appId` and pins the one call.
- **What a tester meets**: macOS 15 and later say Apple could not verify
  the app; it is opened once from System Settings > Privacy & Security >
  Open Anyway; every new build asks for the microphone again (an ad-hoc
  identity is the code's hash). `docs/TESTERS.md` describes it, with the
  Terminal line as the last resort, and `docs/PACKAGING.md` has the
  "damaged" triage. None of it has been seen on a real download.
- **Tests** besides the two above: `tests/packaging.test.ts` (identity,
  runtime, Gatekeeper, the entitlements file, each key true and nothing
  else, the icons each platform takes). The builder's 34 mutations and the
  fixer's 7, each caught.

### R9 — A download page · half a day — DONE 2026-12-08 on the build side

Installers are CI artifacts that expire in 14 days
(`.github/workflows/ci.yml:206`); there are no tags or releases. A GitHub
Release from a `v*` tag, built by the existing package job on both
platforms, with the two installers attached and the guide as the release
text. REFERENCES.md:154 still says the repo is private; it is public.

*(2026-12-03, later: R9 must PUBLISH a GitHub release, not only build
artifacts, for the update notice to work. The session's probe that
evening read `GET
https://api.github.com/repos/spyki-a/forge/releases?per_page=20`: 200,
an empty list. The notice reads only that list: a release whose tag is
`v` + its version (a pre-release counts, a draft does not), whose own
page is `RELEASE_PAGE_PREFIX` + `tag/` + that tag; and the repository
must not be renamed without changing `RELEASES_ADDRESS` and
`RELEASE_PAGE_PREFIX` in `src/shared/update.ts`, because a redirect is
refused. `docs/PACKAGING.md`'s note of that day. The session's estimate:
small, inside R9. 2026-12-08: no longer; the notice reads `latest.json` on
your storage and `RELEASES_ADDRESS` and `RELEASE_PAGE_PREFIX` are gone,
"Changed 2026-12-08" below.)*

**Built 2026-12-08** (`0e167f5`, `76599e8`), run B's second piece; the
session's design and its agents'; pushed with `81aab0a`. **No tag has
been pushed and the job has never run**; GitHub still has no release.
CI makes a DRAFT; publishing it is your press. *(2026-12-08: the draft is
now only the archive; publishing it announces nothing. A version reaches
testers through your own storage, "Changed 2026-12-08" below.)*
- **The `release` job** (`.github/workflows/ci.yml`, "draft release"):
  `if: github.event_name == 'push' && startsWith(github.ref,
  'refs/tags/v')`, so an ordinary push, a pull request and a manual run
  (even one started on a tag) skip it; `needs: package`; `runs-on:
  ubuntu-latest`; `permissions: contents: write` on this job and nowhere
  else (no top-level permissions; GitHub's own token, no stored secret, no
  third-party action); `actions/checkout@v5` with `persist-credentials:
  false`, so the token is not kept in `.git/config` (gh reads `GH_TOKEN`
  from its step). Its steps: `scripts/release-tag.mjs`; the installers
  downloaded by pattern `forge-*`; exactly one `.dmg` and one `.exe`, else
  an annotation; then the make step, three ways: a DRAFT found for the
  tag is refreshed (`gh release upload --clobber`, then `gh release edit
  --draft --prerelease --title --notes-file docs/TESTERS.md`); a
  PUBLISHED release is refused, nothing changed; only gh's own "release
  not found" leads to `gh release create "$TAG" … --draft --prerelease
  --verify-tag --title "$TITLE" --notes-file docs/TESTERS.md`, and any
  other failure to look stops the job with "Could not read whether … already
  has a release", nothing changed (`76599e8`). gh's real "release not found"
  words have not been read: proved against a stand-in gh only.
- **`scripts/release-tag.mjs`**: the tag must be `v` + `package.json`'s
  version, read through the app's own `tagVersion`
  (`src/shared/update.ts`); else `::error::The tag '<tag>' is not
  v<version>, …` and exit 1 (it refuses `v1.0.0`, a bare version, `V…`,
  `v0.1.0-beta.2` and an empty tag). On success it writes `version=` and
  `title=` (`APP_NAME` and the version, "3dit 0.1.0-beta.1").
- **The package job**: the same tag check, before `npm ci`, only on a
  PUSHED tag (`76599e8`), so a manual run started on any tag packs as
  before, unchecked; its Mac leg is pinned to `macos-15` (was
  `macos-latest`), so the artifact is `forge-macos-15`.
- **What a draft hides and what it does not**: the update notice skips a
  draft (`newestRelease` in `src/shared/update.ts` keeps only `draft ===
  false`; 2026-12-08: `newestRelease` is gone and the notice reads no
  release at all, below), and the public releases page does not list it; but a
  tag run's installers, uploaded as artifacts for 14 days, can be
  downloaded from the run's page by any signed-in GitHub user, as every
  manual run's already could. A manual run on the tag's ref while the
  tag's run is going cancels it (the concurrency group is per ref).
- **Tests**: `tests/releaseCi.test.ts` (the triggers, the per-ref
  concurrency, the test job's matrix, the package job's `if`, the one write
  permission, one `gh release create` with its three flags and no
  `--latest`, `git tag`, `git push`, delete or publish, only `actions/*`,
  no `${{ }}` in a `run:` but `npm run ${{ matrix.script }}`, the
  checkout's `persist-credentials`, the order of the steps, the tag
  script on good and bad tags, and the make step run for real with a
  stand-in gh answering not found, a 502, a draft and a published
  release, skipped on Windows).

**Changed 2026-12-08** (`63ff2d2`, `aeaff11`; the session's design and its
agents'), your words of that day (the top block of 2026-12-08/09): the
release no longer lives on GitHub.
- **The draft stays, as the archive.** A pushed `v*` tag still runs the
  tag check, both installers and the `release` job's DRAFT pre-release
  with `docs/TESTERS.md` as its text; `ci.yml` changed only in its
  comments, which now call the draft the private archive (its word; the
  run's artifacts stay downloadable by any signed-in user while the
  repository is public): nothing
  publishes from it, and Publish on it announces nothing. The update
  notice reads `latest.json` (R11's note on the update notice).
  `scripts/release-tag.mjs`'s header says so since `aeaff11` (a comment
  only). Whether the draft is still wanted is yours.
- **`scripts/publish-downloads.mjs <folder> [--dry-run]`** puts a release
  on your storage, by hand, from your Terminal on the Mac, never CI. The
  folder must hold exactly one `.dmg` and one `.exe` (anything else is left
  alone), each named as `electron-builder.yml` makes it for
  `package.json`'s version (`3dit-<version>-mac-arm64.dmg`,
  `3dit-<version>-windows-x64.exe`); an empty file, or one over 314,572,800
  bytes (what wrangler 4.172.1 puts at once, read in its code), is refused.
  It then builds the update file from the app's own `DOWNLOAD_PAGE` and
  checks it with the app's own `readUpdateFile`, and only then prints each
  file's bytes, sha256 and future address. With `--dry-run` it prints the three wrangler
  commands and stops. Without it: `npx wrangler r2 object put
  3dit-downloads/releases/<version>/<name> --file <path> --remote` for the
  dmg, then the exe, then LAST `3dit-downloads/latest.json` with
  `--content-type application/json --cache-control 'public, max-age=60'`
  from a temporary file it removes; a failed put stops it before
  `latest.json`. It runs `npx` through `execFileSync` with an argument
  array, never a shell, and refuses the real puts on Windows. It holds no
  key: wrangler's sign-in is yours. `tests/publishDownloads.test.ts`, 17
  cases, one only on Windows. Only its tests' `--dry-run` has run; never a
  real run.
- **Release day, as it now is**: seven steps from your word and the tag
  to `curl -sI` and an installed older build's Check now, with why the
  download page links the new files before the real run from beta.2 on
  (beta.1 exempt): `docs/PACKAGING.md`, "Off GitHub", the one place they
  are written out. This order, or a split of the script, is yours to
  decide. (2026-12-09, the session's decision, not yours: for beta.1 the
  order is reversed. A manual run at the commit after the nine, the
  publish script before any tag, your check-list pass on that download,
  then the tag on the commit you checked, whose pair stays in the draft
  and is not put on the storage; the top block of 2026-12-08/09 and
  `docs/PACKAGING.md`, "Off GitHub", "beta.1's installers". These seven
  steps apply from beta.2 on, unless you ask for beta.1's order again.)
- **What a tester downloads**: from `https://3dit.meme/download` (yours to
  make; 404 on 2026-12-09), which is to link
  `https://downloads.3dit.meme/releases/<version>/<file>`. No installer is
  on the storage yet; the first real installers (manual run 48201968067 at
  `4baaa71`, the top block) were built before the move and are superseded.

### R10 — The tester guide, and the Ollama run · a day — the guide and the hints DONE 2026-12-08 on the build side; the Ollama run not done

A README for testers: Gatekeeper and SmartScreen steps; Apple Silicon and
x64 only; install the library first; LM Studio with `google/gemma-4-e2b`,
picked by hand in the gear (the model defaults to none); how to report.
**The AI helper** (since 2026-10-16, `CLIPS.md` §3a.4, §16.40–41): Settings
(the gear) → AI helper (Python) → **Install the AI helper · 166 MB** (201 MB
on Windows), the only place it is installed; on a Mac, Remove it there before
deleting the app. The hosts a restricted network must allow: for the
install, github.com (which redirects to release-assets.githubusercontent.com)
and files.pythonhosted.org, fetched through the system's own network
settings, proxy included (Chromium's stack, `CLIPS.md` §15 row 19; not yet
measured behind a real proxy, so say so in the guide); for each
model press, huggingface.co and *.hf.co (storage.googleapis.com for the face
finder), which need a direct connection or a proxy set in `HTTPS_PROXY`,
as the Settings row says. On Windows, if the row says "needs Microsoft's
Visual C++ runtime", install it from the link and press Check again. The
app's own hints send people to Ollama (`src/main/director.ts:182`) and Auto
prefers it, yet Ollama has never been run against a real model here: run it
once and record it in `EVAL.md`, or point the hints at LM Studio.

*(2026-12-03, later: the guide's "how to report" now has a way to point
at: Help › Report a Problem… (what the card shows, that nothing is sent
before Send, and Copy when Send fails, as every Send does until the
receiver is deployed, `CLIPS.md` §16.147), and where the log is: Help ›
Show Logs, `main.log` in the `logs` folder of the app's data folder. It
should also say "map a drive letter" for footage on a share (`CLIPS.md`
§16.144).)*

**Built 2026-12-08** (`ad69322`, `689dc67`, `bad6c77`; `81aab0a`), run B's
third piece and the whole review's fixes; the session's design and its
agents'; pushed with `81aab0a`. The second way of the last sentence above
was taken: the hints point at LM Studio, and **the Ollama run was not
made** (the session's decision: the guide says "Ollama also works in the
same place, but it has not been tested in this beta. Please use LM
Studio."; a real Ollama run is after the beta).
- **Auto asks LM Studio first** (`src/shared/director/provider.ts`
  `chooseProvider`, two sites, and `Director.tsx`, a third): on Auto a
  ready OpenAI-shaped server on this computer is chosen before a ready
  Ollama (`const local = [openai, ollama]`, was `[ollama, openai]`);
  "No model available." lists LM Studio's reason before Ollama's
  (`const reasons = [openai, ollama]`); and the Director's "who answers"
  line now takes `chooseProvider`'s own choice instead of keeping an
  order of its own, falling back to the OpenAI-shaped row when nothing is
  ready. Local before hosted is unchanged, an explicit choice is still
  honoured or fails, no sentence is reworded, and `directorStatus()` keeps
  its `[ollama, openai]` order. Three consequences, by design: on Auto
  with nothing ready and a hosted address set, the Director's line and
  "No model available." now lead with the hosted row's reason instead of
  Ollama's install hint; an LM Studio on another computer (not loopback,
  so a `hosted` row) still ranks after a ready Ollama; and a person
  running both servers, each with a model, now gets LM Studio on Auto
  where they got Ollama (choosing Ollama still works). The line's two
  hosted cases are rendered in `tests/renderer/directorWhoAnswers.test.ts`
  (`bad6c77`).
- **The guide** is `docs/TESTERS.md`, 2,200 words by `wc -w` at `81aab0a`,
  and it is also the release's text: the release job passes it to gh as
  the draft's notes, read at the tag, so corrections from R12 must land
  before the tag. Its sections: "What this is, and what it is not",
  "Which computers", "Download and open" (the Mac's Open Anyway route with
  the Terminal line as the last resort; on Windows the browser's hold-back,
  SmartScreen's More info and Run anyway, and the installer's
  **Only for me** page, `81aab0a`), "The first screen", "Your first edit",
  "The AI helper", "The speech model and the subject finder", "The
  library", "Connecting a model", "What works with nothing installed",
  "Footage on a network share", "Reporting a problem" (most file names
  become `[file]`, titles and names with spaces may not, read the card
  before Send, `bad6c77`), "Updates", "Removing 3dit", "Known limits".
  Every step of a real download, an uninstall and an update is written as
  expected: nobody has done them yet.
- **`tests/testersGuide.test.ts`** holds the guide's on-screen words to
  the source: the title is `# ${APP_NAME} ${version}`; the installer names
  and the data folder are built from `package.json` and
  `electron-builder.yml`; every bold span is the app's own words in `src/`
  (whole words, comments stripped, `bad6c77`), a size built from the same
  constants the app formats (the AI helper's, the three speech models', the
  subject finder's, the library's `Get · <size>` from `BUILT_IN_MANIFEST`),
  or one of a short list of the systems' and LM Studio's words; the
  plain-text sizes are built from the constants too; a `Help > X` span is
  exactly a menu label; links are absolute https; no stray markdown star
  (GitHub renders the release text); no placeholder, no "sidecar", no bare
  "Forge"; at most 2,200 words. So moving the manifest to pack v2 fails the
  suite until both "57 MB" become 52 MB. The builder's 17 mutations and the
  fixer's 11, each caught.
- **Not done**: the Ollama run of this entry's heading; no Ollama run is
  recorded in `docs/EVAL.md`.

**Changed 2026-12-09** (`c8425bb`, `bf34748`, `a5282d3`, `9e3d294`; the
build's agents, inside the build because `tests/testersGuide.test.ts`
holds every bold span to `src`), your "ill go with your recommendation"
(the top block of 2026-12-09): three changes to `docs/TESTERS.md`, and
nothing else in it. "What works with nothing installed" lost the bold
**Strip flashes** (hidden for 0.1) and "titles, " (the 50 title templates
come with the asset library): it reads "Importing, editing, preview, text,
**Grid split**, colour and export all work with no downloads."; the setup
card's bold quote became **Graphics and effects are built in: nothing to
download.** The test gained two cases: "names no tool that is hidden: …",
which reads `HIDDEN_TOOLS` and each hidden label from `shelf/tools.ts`'s
source (`bf34748`), and "claims no titles among what works with nothing
installed: …" (`9e3d294`); each mutation-checked. Not taken: one sentence on
yt-dlp's two-week refresh (yours; the guide's words today are still
true).

### R11 — A log file · a day — DONE 2026-12-03 on the build side

Nothing is written to disk today. `electron-log` or a small writer under
`userData/logs/`: the main process's errors, each IPC failure, the
Director's notes, the export's ffmpeg stderr; `Help › Show Logs` reveals the
folder. Without it a tester's report is "it didn't work".

*(2026-12-03: not built at `cbf64db`; it comes after the Clean preset's
font, with Report a problem and the update notice beside it (the top
block's "2026-12-01, later", items (6) and (7)). The security review's
requirements for all three are `docs/SECURITY.md` §11 (no key, header,
request body, model answer, transcript or title in the log; addresses as
host only, home as `~`), and day one's note after R3 adds two: forward
the page's console, and take folders and key shapes out of every line.
2026-12-03, later: built, with Report a problem and the update notice,
in the three notes below; the top block's "2026-12-03, later".)*

**Built 2026-12-03** (`cae2057`, `fcbf50c`; `075df5c`), **pushed
2026-12-03** with `e866905`; the session's design and its agents', within
this entry and `docs/SECURITY.md` §11's requirements; you have tried none
of it. The pure half is `src/shared/logText.ts`, the writer
`src/main/log.ts` (no Electron import).
- **The file**: `userData/logs/main.log` (`LOG_FOLDER` `'logs'`;
  `LOG_FILES` `main.log`, `main.1.log`, `main.2.log`, newest first, three
  at most). Before a write that would take a file with something in it
  past `LOG_ROTATE_BYTES` (1024 × 1024), `main.1.log` becomes `main.2.log`
  (the old one goes), then `main.log` becomes `main.1.log`
  (`rotationSteps`); the size is read again first, so a second copy of the
  app that turned the files over already does not turn them twice.
  `writeLog(level, source, message)` only queues; `flushLog` writes the
  queue with one synchronous append on the next turn (`setImmediate`),
  never throws, and drops a batch it cannot write, silently. At most
  `LOG_MAX_PENDING` = 5000 lines wait; past it the oldest go and the next
  write opens with `warn app <N> log lines were dropped (too many at
  once)`. Nothing is written before `initLog`.
- **A line** (`formatLine`): `<ISO time> <level> <source> <message>`,
  level `error`, `warn` or `info`, source `app`, `page`, `helper`,
  `export`, `model` or `ipc` (`model` is not used yet); line breaks become
  ` | `.
- **The sources**, first thing in `src/main/index.ts` at module level:
  `initLog({ dir: join(app.getPath('userData'), LOG_FOLDER), home:
  homedir(), secrets: savedKeys })`; `captureConsole(console)`, so every
  `console.error` and `console.warn` of main is a line and still reaches
  the terminal with the same arguments; `logIpcFailures(ipcMain)` before
  `registerIpc`, which wraps `ipcMain.handle` once, so a handler's throw
  or rejection writes `<channel> failed: <message>` under `ipc` and goes to
  the page exactly as before (the same value, a sync throw still sync): 88
  handle sites at `075df5c` (comments left out), all in `src/main/ipc.ts`
  inside `registerIpc` (81 at `cae2057`; the test asks at least 81); the
  `ipcMain.on` listeners are not wrapped (a throw there is the monitor's,
  below). Two process events that only listen, `uncaughtExceptionMonitor`
  and `warning` named `UnhandledPromiseRejectionWarning` (`fatalMessage`,
  with the stack), so Electron's own dialog and Node's crash are
  unchanged. The start line (`startMessage`): `<name> <version> started
  (development|packaged); <platform> <system version>, <arch>; Electron
  <v>, Chrome <v>`. The editor window's `console-message`, its `error` and
  `warning` levels only (`pageConsoleLine`; `caughtError`'s raw text
  arrives this way; the hidden graphics window's console is not written).
  A job's end (`queue.ts` `logJobEnd`, `jobEntries`): `<preset> job done
  in X s`, or `<preset> job failed after X s; ffmpeg's last N lines follow`
  and then each of ffmpeg's last stderr lines as `ffmpeg: <line>`, at most
  `FFMPEG_LOG_TAIL_LINES` = 40, carried on the failure's Error as the
  non-enumerable `stderrTail` (`src/main/ffmpeg/run.ts`; its message is the
  12 lines it always was); a cancel writes nothing. A reframe job rethrows
  a new Error (`reframe/analyse.ts`), so its ffmpeg tail is lost
  (`findShots` runs at `-loglevel info`, which can carry a phone's
  metadata: piece 1's fixer asks that it be filtered first if that tail is
  ever carried). The AI
  helper (`sidecar/service.ts`): started (the process id and `pack <n>` or
  the source's kind, never a folder), ready, stopped (code or signal, `,
  as asked`), kept stopping, and `stopping the AI helper`; its own stderr
  (`console.log`) is not written. `flushLog()` stands right before each of
  the three `dialog.showErrorBox` calls (the window gone, the preload, the
  binaries), which block main, on `will-quit`, and in the
  `uncaughtExceptionMonitor` listener after its line.
- **Taken out of every line** (`redactText`, in this order): the exact
  saved keys (`withoutSecrets`: trimmed, at least `SECRET_MIN_LENGTH` = 4
  characters, as saved, percent-encoded or JSON-escaped, to `[key]`; asked
  of `savedKeys()` in `src/main/store.ts`, the Director's hosted key and
  the hosted voice's, at each write), FIRST, so a shape rule cannot take a
  saved key's head and leave its tail; key-shaped runs (`withoutLogKeys`:
  `errorText`'s shapes, then `Authorization: Basic …`, a bare `Basic
  <base64>` holding a digit, `+`, `/` or `=`, an `(x-)api-key` field, and
  `gsk_`, `ghp_`, `gho_`, `hf_`, `github_pat_` tokens); any account's folder
  (`withoutUserFolders`: `/Users/<name>`, `/home/<name>`,
  `<drive>:\Users\<name>`, `Documents and Settings\<name>`, in any case,
  either slash, doubled, JSON's `\/`, percent-encoded, and the 8.3 short
  form, to `~`); the person's own home in the same forms, whole folder
  names only (`withoutHome`, for a home under no account folder); V8's
  quote of the text a JSON parse refused (`withoutParseSnippet`, to `…`).
  `cleanMessage` cuts at `LOG_LINE_MAX` = 2000 LAST, so a cut cannot leave
  half a key. A batch whose saved keys cannot be read is dropped, not
  written without them. Lines read back (`lastLogLines`) go through
  `redactText` again, so a key saved after its line is out too, and
  nothing is read back when the keys cannot be read.
- **Kept on purpose**: media file names (`~/Movies/Bride 5.30pm.mp4`;
  folders become `~`), the builder's decision, left to you. **Never
  written**: a job's input or name; anything of a report (Report a
  Problem, below). **Known to get through** (the agents' reports): a line
  that quotes only part of a key keeps that part; the voice endpoint's
  error body (`src/main/voice.ts:208`, its key taken out) and Ollama's
  error sentence (`src/main/director.ts:401`) are thrown, so the wrapper
  now writes them, and a local voice server's refusal could echo the
  narration's words.
- **Help › Show Logs** (`src/main/menu.ts` `showLogs`): `ensureLogFile()`,
  which makes the file when there is none, then `shell.showItemInFolder`;
  silent when the file cannot be made (a file named `logs` in userData, a
  read-only folder), by the fixer's choice. Main's own: no channel, and
  the preload holds nothing for it.
- **Tests**: `tests/logText.test.ts` (the line's form and cut, each
  redaction and its order, the account folders in every form named above,
  a home under no account folder through `redactText`, the parse quote, the
  rotation's arithmetic, the last lines, a job's lines);
  `tests/logWriter.test.ts` (the real writer in temp folders: the queue,
  rotation to three files, a write that fails, keys that cannot be read on
  write and on read back, the drop line, a second copy's rotation, the
  saved keys from main's own store and the home taken out of every line
  written and read back, the console still reaching the terminal, the
  page's two levels, the fatal lines); `tests/logIpc.test.ts` (the wrapper
  on eight kinds of handler, the same value by identity; the wiring in
  `index.ts`; every handle site counted inside `registerIpc`; `flushLog`
  before each of the three dialogs; main's 16 `console.error` and
  `console.warn` sites counted, each opening with the app's own words;
  Show Logs not a channel; a job's end; who calls `writeLog`);
  `tests/ffmpegLogTail.test.ts` (40 lines carried, the message still 12).
  The builder's 24 mutations and the fixer's 14, each caught.

**Changed 2026-12-08** (`6850863`, `20b7d51`; `48bacf0`), your answer of
2026-12-08 to `CLIPS.md` §16.148 ("take them off"): **media file names and
the person's folders are now taken out of the log**; "Kept on purpose:
media file names" above is no longer true. Run A's first piece and the
whole review's fixes; pushed with `48bacf0`.
- **Where**: `withoutFileNames` (`src/shared/logText.ts`), called LAST in
  `redactText`, after the keys, the account folders, the home and the
  parse quote, so the account is already `~` where it under-reaches; and
  so again on every line read back for a report (`lastLogLines` runs
  `redactText` again), so a line an earlier build wrote is clean in the
  report, though not in the raw file Help › Show Logs opens.
- **Its passes, in order**: an earlier pass's `[file]` is turned into the
  pass's own mark, which no rule spans (`20b7d51`); the app's own code is
  set aside (a quoted or bracketed code path, a stack frame with no
  brackets whose path may hold spaces, a bare code path: `app.asar`,
  `node_modules`, `out/main` and the like, development's `src/main`…, the
  AI helper's `forge_sidecar` and `site-packages` frames, and the bundled
  ffmpeg and ffprobe); a quoted rooted path; an unquoted rooted path (a
  `file:` address, `~`, a drive letter in either case and in ffmpeg's
  filter escape or percent-encoded, a share, a separator after a space, a
  quote, a bracket, `=`, a backtick, `;` or ": "), up to a known extension
  or to ": ", ";", ")", " -> ", the next flag, a closing full stop or the
  end; main's own sentences that start with a bare name (`<name> could
  not be read`, `… could not be converted`); a bare name or a relative path
  with no space and a known extension, never holding `=`. Each becomes
  `[file]` plus its known extension in lower case (`FILE_WORD`), a folder
  `[folder]` (`FOLDER_WORD`).
- **`LOG_FILE_EXTENSIONS`**: every media kind the app imports
  (`ALL_EXTENSIONS`), `forge`, `forgelook`, `cube`, `ass`, `srt`, `vtt`,
  `svg`, `txt`, `json`, `part`, and `CAMERA_EXTENSIONS` (`48bacf0`): `mts`,
  `m2ts`, `mxf`, `braw`, `r3d`, `cr2`, `cr3`, `nef`, `arw`, `dng`, `raf`,
  `orf`, `rw2`, which the app does not import but a wedding's footage
  often arrives as.
- **Kept on purpose**: the app's own code paths, with their line and
  column; a failed export's graph script's own name, `graph-<uuid>.txt`
  (the app made it; its folders still go); `node:internal/…`.
- **Running it twice changes nothing** (`20b7d51`): the idempotence corpus
  in `tests/logFileNames.test.ts` (the measured subtitles line,
  `subtitles=…`, `name=…`, `?p=…&x=1`, a `;`-joined pair among it) pins it.
- **Known to get through** (the code's own comment, `cloud/report/README.md`,
  `docs/TESTERS.md`): a bare name with spaces in a sentence the app does
  not know ("Bride 5.30pm.jpg" loses only its last word); an extension not
  on the list; a quoted name holding its own quote followed by a space; a
  project's, a clip's or a linked video's title (a yt-dlp line keeps it);
  a relative path with a space or with no known extension; the bytes
  already on disk from an earlier build. And two that cost only diagnosis:
  Node's unquoted `C:\Program Files\3dit\…\ffprobe.exe` comes out
  half-eaten (nothing of the person's), and huggingface address paths
  become `[file]`.
- **Tests**: `tests/logFileNames.test.ts` (every measured shape, the kept
  code, the camera names, the cut order, idempotence);
  `tests/integration/logFileNames.int.test.ts` (the bundled ffmpeg's own
  lines on both CI runners, passed on `windows-latest` at `48bacf0`);
  `tests/logText.test.ts`, `tests/logWriter.test.ts` (end to end through
  the real writer and read-back). The builder's 24 mutations, each caught
  but one, whose step (the pre-pass) guarded nothing then and was removed,
  and put back by the fixer with a job and a test; the fixer's 15, each
  caught.

**Report a Problem, built 2026-12-03** (`c8453ab`, `e7f473b`; `075df5c`),
the decision of 2026-12-01, item (6), in the top block; pushed with
`e866905`. The session's design and its agents'.
- **What it is** (`src/shared/report.ts`, pure): `REPORT_ADDRESS`
  `https://3dit.meme/api/report`, the page never chooses it;
  `REPORT_TIMEOUT_MS` 15,000; `REPORT_MAX_BYTES` 64 × 1024;
  `REPORT_MESSAGE_MAX` 4000; `REPORT_EMAIL_MAX` 200; `REPORT_LOG_LINES`
  200. The body is `version`, `system`, `message`, `email`, `log` and no
  other field. `readReportInput` reads the page's object as a stranger's:
  the message trimmed and capped, the email trimmed and, when longer than
  its cap, kept one character past it so the shape check refuses it (a
  cut address would be someone else's), `includeLog` true only when exactly `true`, every
  other field dropped. `isEmailShape`: one address, a name, an `@`, a host
  with a dot, no space and no second `@`. `systemLabel` writes the system
  in a person's words: `macOS 15.5, Apple silicon`, `Windows 11, x64` (a
  `10.0.<build>` from build 22000 is Windows 11). `fitLog` keeps the
  newest lines that fit in what `REPORT_MAX_BYTES` leaves once the other
  fields are counted at their largest, `REPORT_WORDS_RESERVE` = 6 ×
  (4000 + 200) bytes, and counts the oldest it left out, so the lines the
  card shows are the lines sent whatever is typed after. `reportText` is
  Copy's text, the same fields. `receiverSaidYes`: a 2xx whose answer is
  `{"ok":true}`; a 404, a 405 or an HTML page is "could not be sent".
- **Main's half** (`src/main/report.ts`): `reportPreview`, when the card
  opens, forgets the last opening, reads the version, the system and
  `lastLogLines(200)` (clean, above), fits them and keeps what the card
  was shown; nothing is sent or fetched. `sendReport` refuses an empty
  message (`REPORT_NEEDS_WORDS`, "Write what happened first, then press
  Send.") and an email that is not one address (`REPORT_EMAIL_REFUSED`,
  "That email address does not look right. Check it, or leave the box
  empty.") before anything else, then builds the body from
  the kept lines only: with no preview, Send and Copy are refused
  (`REPORT_NOT_SENT`) and the log is never read fresh. One send at a time
  (a second Send while one is out is refused, no request). The one request:
  `method: 'POST'`, the one header `content-type: application/json`,
  `redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`,
  `signal: AbortSignal.timeout(15_000)`; no key, no cookie. `answerHead`
  reads at most 4,096 bytes of the answer. A failure is one of three
  sentences (`sendFailure`): a time-out `PLAIN_TOO_SLOW`, "It took too
  long to answer. Try again."; no network `PLAIN_NO_NETWORK`, "The
  internet could not be reached. Check the connection, then try again.";
  anything else `REPORT_NOT_SENT`, "The report could not be sent. Press
  Copy to keep it, and send it another way.". The three report sentences
  are in `PLAIN_ERROR_SENTENCES`, and none names the email or the person's
  words, so the wrapper's log line carries neither. Nothing of a report is
  logged or written to disk. `copyReport` puts `reportText` on the
  clipboard through Electron's `clipboard.writeText`.
- **The channels** (`src/main/ipc.ts`, inside `registerIpc`):
  `report:preview` (takes nothing), `report:send` and `report:copy` (the
  page's object, read by `readReportInput`); the bridge's methods that call
  them (`src/preload/index.ts`) are `reportPreview`, `sendReport` and
  `copyReport`.
- **The card** (`src/renderer/src/components/ReportProblem.tsx`): Help ›
  `Report a Problem…` sends `report` to the page, which opens it as it
  opens the shortcuts sheet. A dialog (`role="dialog"`, `aria-modal`); the
  title `Report a problem`; `What happened?` (a box that takes the focus);
  `Email, if you want a reply (optional)`; `This is what will be sent.
  Nothing is sent until you press Send.`; `Version` and `System`; the
  switch `Include the last lines of the log` (on; off takes the lines out
  of the box and out of what is sent); the log box, or `Nothing in the
  log yet.`; when cut, `The oldest <n> lines were left out to keep the
  report small.`; `Cancel`, `Copy`, `Send`. `Reading the log…` until main
  answers; Copy is dead until then, and Send until then, until words are
  written and while a send is out (`Sending…`). A refused email is said on
  the page before anything reaches main. After a success: `Sent. Thank
  you.`, both boxes emptied, Cancel reads `Close`. A failure shows main's
  sentence on its own line (through `caughtError`), and Copy stays; Copy
  says `Copied.`. Escape closes it and is marked handled, so full screen
  stays; the X and Cancel close it; a press on the backdrop does not. The
  card never scrolls as a whole: the log box gives up height and every
  other part keeps its own, so Cancel, Copy and Send stay on screen at the
  smallest window.
- **The receiver** (`cloud/report/functions/api/report.js`, one
  Cloudflare Pages Function, plain JavaScript, no dependency), in order:
  anything but POST 405; anything not sent as `application/json` 415 (a
  web page can make its visitors' browsers send a plain-text form without
  asking first, not a JSON one, which would be asked with OPTIONS and get
  405); a body over 64 KB 413 (by `content-length`, and by reading no
  further than that); the sender's counter for the hour, at most 20
  (`MAX_PER_HOUR`), 429 past it, counting every POST under the size limit,
  readable or not; not JSON, or no message, 400; anything going wrong
  inside 500. It keeps only the app's five fields, each capped again
  (`CAPS`: version 40, system 80, message 4000, email 200, a log line
  2100, 200 lines, the newest kept), and an email that is not one address
  (the app's own pattern, held identical by a test) as `''`; the function
  puts a report into the KV namespace bound as `REPORTS` (a stand-in KV in
  its tests) under `report:<ISO time>:<random UUID>` with `received`, with
  a 180-day expiry, and the counter under `rate:<SHA-256 of address|day[|RATE_SALT]>:<hour>` for 2
  hours, the address itself never stored. A log line is capped at 2100,
  not 2000, because the app writes up to 2000 characters of message after
  a prefix of up to 38 (`<ISO time> error helper `), and reading back can
  lengthen a short saved key's `[key]` by a character (`075df5c`). The
  answer is `{"ok":true}` or `{"ok":false}` with no detail; nothing reads
  a report back over the web. `cloud/report/README.md` gives you the steps
  for the site that serves 3dit.meme (a `REPORTS` block in its
  `wrangler.toml`, the file beside `notify.js`, the optional `RATE_SALT`
  secret, the deploy, a check), how to read the reports with `wrangler kv`,
  what the counter's hash does and does not hide, the KV write limit (not
  checked), and the privacy page. **It is not deployed**: nothing is sent
  anywhere it can be received today, and every Send fails with
  `REPORT_NOT_SENT`. *(2026-12-08: deployed by the session on your
  word; the "Changed 2026-12-08" note below.)* `cloud/` is not in the installer.
- **Tests**: `tests/report.test.ts` (the input, the email's shape, the
  system label, `fitLog`, the body and Copy's text, the receiver's yes, the
  fixed address); `tests/reportMain.test.ts` (opening fetches nothing;
  Send's one request and its exact options; no preview, no Send and no
  Copy, and no older opening reused; one send at a time; nothing of the
  report in the log); `tests/reportIpc.test.ts` (the three channels
  through the real `registerIpc`, a raw key and home written into
  `main.log` coming back clean, the preload's three calls);
  `tests/reportMenu.test.ts` (Help's items); `tests/reportReceiver.test.ts`
  (every rule above against a stand-in KV, and the app's own report at its
  limits stored field for field); `tests/renderer/reportCard.test.tsx`
  (the faces, Send dead without a preview, the layout's classes);
  `tests/fullScreen.test.ts` (its Escape). The builder's 32 mutations and
  the fixer's 16, each caught; the one-send-at-a-time mutation only by
  the test's 120 s time-out.

**Changed 2026-12-08** (`6850863`, `20b7d51`; the receiver by the
session), your answers of 2026-12-08 to `CLIPS.md` §16.147 and §16.150.
- **The receiver is deployed** on your Cloudflare by the session, through
  your Terminal, the same day: the `REPORTS` KV namespace made and bound in
  the site's `wrangler.toml`, `functions/api/report.js` copied identical to
  `cloud/report/functions/api/report.js`, the `RATE_SALT` secret set (made
  by openssl, never shown), the site redeployed. Read afterwards: GET
  `https://3dit.meme/api/report` 405 `{"ok":false}`; one test POST 200
  `{"ok":true}`, stored under a `report:2026-12-08T15:34:45.624Z:…` key
  (left there; its text says "Safe to delete"); a `text/plain` POST 415;
  the front page 200; `/api/notify` answers GET with 405 as before. **Send
  from the app itself has not been pressed.** Found, older than this work
  and not fixed (it needs your word, since the fix redeploys the site): the
  site serves its own `wrangler.toml` and `README.md` as files (KV ids and
  local folder names, no secret), and its privacy page has no line about
  reports.
- **Help keeps one report item**, `Report a Problem…`: `Report an Issue`
  and its `shell.openExternal` are gone from `src/main/menu.ts`; Help reads
  `Keyboard Shortcuts`, `Set Up…`, `Show Logs`, `Report a Problem…`.
- **The GitHub link is inside the card**, above Cancel, Copy and Send, in
  every face but after a send that worked (`20b7d51`): `Or write it on the
  project's GitHub page.` (`REPORT_ISSUES_LINK`, a button) and `That page
  is public.` (`REPORT_ISSUES_PUBLIC`); the press opens the fixed
  `REPORT_ISSUES_ADDRESS`, `https://github.com/spyki-a/forge/issues`,
  through `window.open`, which main's window guard hands the browser.
  *(Later on 2026-12-08, `bb480c7`: gone, "Changed again" below.)*
- **Copy leaves the email out**: `reportText` holds no email, and the card
  hands `copyReport` an empty email (`20b7d51`), since the text may be
  pasted on that public page; what Send sends, the email included, is
  unchanged.
- **`REPORT_NOT_SENT`** now reads "The report could not be sent. Press
  Copy to keep it, then paste it on the project's GitHub page."
  *(Later on 2026-12-08, `bb480c7`: back to "…and send it another way.",
  below.)*
- Tests changed: `tests/reportMenu.test.ts` (Help's one report item),
  `tests/windowGuardMain.test.ts` (below, `docs/SECURITY.md` §16),
  `tests/renderer/reportCard.test.tsx` (the link line in five faces and
  not after a send, one window open by any spelling), `tests/report.test.ts`
  and `tests/reportMain.test.ts` (no email in Copy).

**Changed again 2026-12-08** (`bb480c7`), your words of that day (the top
block of 2026-12-08/09; your "1) got it" to the session's first point):
the card opens no link.
- **The GitHub line is gone**: `REPORT_ISSUES_ADDRESS`,
  `REPORT_ISSUES_LINK`, `REPORT_ISSUES_PUBLIC`, `openIssuesPage`, its
  `window.open` and the `data-report-issues-line` markup are removed. The
  card has no link of any kind in any face.
- **`REPORT_NOT_SENT`** is again "The report could not be sent. Press Copy
  to keep it, and send it another way." (`src/shared/report.ts`), the
  sentence before `20b7d51`, word for word. Where "another way" points has
  no contact yet: yours to name.
- **Copy still leaves the email out**, and Send, the preview, the
  receiver's address `REPORT_ADDRESS` and Help's one item are unchanged.
- **Tests**: `tests/renderer/reportCard.test.tsx` (no GitHub line, no
  link, no `href` in six faces; the exact restored sentence; no
  `window.open` by any spelling and no `openExternal` in the card);
  `tests/renderer/updateNotice.test.ts` holds the page's ONE `window.open`
  to `components/UpdateBar.tsx`. The census lost the card's two labels
  (1347 to 1345 checked, read on the harness page on 2026-12-09). Not
  read in the real window or an installed app.

**The update notice, built 2026-12-03** (`b4837c3`, `efc181b`; `075df5c`),
the decision of 2026-12-01, item (7), in the top block; stopped mid-build
by your hold that afternoon and finished on your "lets continue now";
pushed with `e866905`. The session's design and its agents'.
- **What it is** (`src/shared/update.ts`, pure): `RELEASES_ADDRESS`
  `https://api.github.com/repos/spyki-a/forge/releases?per_page=20`;
  `RELEASE_PAGE_PREFIX` `https://github.com/spyki-a/forge/releases/`;
  `UPDATE_USER_AGENT` `'3dit'`; `UPDATE_TIMEOUT_MS` 10,000;
  `UPDATE_LAUNCH_DELAY_MS` 15,000; `UPDATE_ANSWER_MAX_BYTES` 2 MB;
  `VERSION_MAX` 64. `parseVersion`: three numbers with no leading zero,
  then an optional `-` and dot-separated parts, no `+build`, at most 64
  characters, else nothing. `compareVersions`: the numbers first; then a
  release above any pre-release of the same numbers; then the pre-release's
  parts in turn, a number as a number, a number below a word, more parts
  above fewer (its tests: `0.1.0-beta.10` over `0.1.0-beta.9`; `0.1.0`
  over `0.1.0-beta.99`); an unreadable version of the app's own means no
  notice. `tagVersion`: `v` and a version. `safeReleasePage`: the address
  as the browser would parse it must be exactly what was written and be
  `RELEASE_PAGE_PREFIX` + `tag/` + a tag, so never a file under the
  releases. `newestRelease` reads only `draft` (must be `false`),
  `tag_name` and `html_url` of the first 100 entries, never an asset's
  address; pre-releases count; the page is kept only when it is that
  release's own tag page. `noticeFor`: newer than the app and newer than
  the version put off with Later.
- **Main's half** (`src/main/update.ts`): `checkForUpdate` makes no request
  when the app's own version cannot be read, else one: `method: 'GET'`,
  headers `accept: application/vnd.github+json` and `user-agent: 3dit`
  only, `redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`,
  `AbortSignal.timeout(10_000)`, which also cuts a body that never ends;
  only status 200; `answerText` reads at most 2 MB and refuses past it. A
  failure is `PLAIN_TOO_SLOW`, `PLAIN_NO_NETWORK` or `UPDATE_NOT_CHECKED`,
  "Could not check for a new version. Try again later." (a 403 for
  GitHub's unauthenticated limit, a 404, an answer that is not a list).
  `scheduleLaunchCheck` (from `ready-to-show`): a packaged app only, once
  per run, 15 s later, the switch read when it runs; a failure is one
  `warn app` line, `the update check failed: <sentence>`, and nothing on
  screen; a newer version goes to the window (`update:available`). The
  bar's Later puts off only what the launch check offered (Check now's
  result is no offer; the row has no Later). Nothing in any path downloads
  or installs anything: Download opens the release's page in the browser.
- **The settings** (`src/main/store.ts`): `updates: { notice: true, later:
  '' }` by default; a `notice` that is not a boolean, or a file written
  before the field existed, reads as on; a `later` that is not a version
  reads as `''`; `updates` is main's key, which the window's settings
  channel refuses. **The channels**: `update:state` (nothing), `update:notice`
  (a boolean, anything else refused), `update:check` (nothing),
  `update:later` (nothing; main saves the version it offered); main sends
  `update:available`. The bridge's methods: `updateState`,
  `setUpdateNotice`, `checkUpdate`, `updateLater` and `onUpdateAvailable`.
- **The bar** (`src/renderer/src/components/UpdateBar.tsx`): `<name>
  <version> is out.` (`APP_NAME`, `src/shared/appName.ts`, `'Forge'`, held
  equal to `electron-builder.yml`'s `productName` by
  `tests/appName.test.ts`, and used by the recovery bar too), `Download`
  (drawn only for `safeReleasePage`'s page, checked again at the press,
  opened through `window.open`, which main's window guard hands the
  browser for an https address) and `Later` (the bar goes). Under the
  recovery bar, above the header, with the recovery bar's room for the
  Mac's window buttons. **The Settings row**: `Updates`, `Version <v>`,
  the switch `Tell me when a new version is out`, `Check now` (dead while
  a check runs), and its line: `You have the newest version.`, or `<name>
  <version> is out.` with `Download` (only for the release's own page,
  `075df5c`), or the failure's sentence. The fallback bridge answers the
  row's presses with `BRIDGE_DID_NOT_LOAD`.
- **Tests**: `tests/update.test.ts` (newer, the caps, the newest release,
  the Download address, Later); `tests/updateMain.test.ts` (the request's
  exact form, the time limit and a body that never ends, the caps and
  statuses, the launch check); `tests/updateIpc.test.ts` (the channels
  through the real `registerIpc`, an older settings file reading as on,
  Later after Check now saving nothing, the preload and `index.ts`);
  `tests/appName.test.ts`; `tests/renderer/updateNotice.test.ts` (the bar
  and the row); `tests/renderer/updateStore.test.ts`;
  `tests/windowButtons.test.ts` (the bar's room and App's one mount);
  `tests/renderer/fallbackBridge.test.ts`. The builder's 27 mutations and
  the fixer's 12, each caught.

**Changed 2026-12-08** (`528cbea`, `2673002`; the session's design and its
agents'), your words of that day (the top block of 2026-12-08/09): the
check reads your own update file, nothing of GitHub's. The notes above
on `RELEASES_ADDRESS`, `RELEASE_PAGE_PREFIX`, `newestRelease`,
`safeReleasePage` and GitHub's release list are the record of 2026-12-03.
- **The file**: `UPDATE_FILE_ADDRESS`
  `https://downloads.3dit.meme/latest.json` (`src/shared/update.ts`), one
  JSON object, `{"version":"0.1.0-beta.1","page":"https://3dit.meme/download"}`
  as it stands on your storage since 2026-12-09, written by
  `scripts/publish-downloads.mjs` (R9's "Changed 2026-12-08").
  `readUpdateFile` reads only `version` and `page`; anything else in the
  object is ignored. `version` must be a version as `parseVersion` reads
  it (capped at `VERSION_MAX`, 64, before it is matched): the BARE version,
  so `v0.1.0-beta.2` is refused. An array (even one carrying a version), a
  string, a number, `null`, `{}`, a version that does not parse or GitHub's
  old list is a failed check, `UPDATE_NOT_CHECKED`. "Newer" is still
  `compareVersions`; the app's own version or an older one is "the
  newest".
- **The request** (`src/main/update.ts`): one GET, `accept:
  application/json` and `user-agent: 3dit` only, `redirect: 'error'`,
  `credentials: 'omit'`, `cache: 'no-store'`, `AbortSignal.timeout`
  (10 s); only status 200; the answer read no further than
  `UPDATE_ANSWER_MAX_BYTES`, now 4 KiB (was 2 MB); a non-200, a wrong
  shape, text that is not JSON, an empty body or an answer past the cap
  throws `UPDATE_NOT_CHECKED`; a time-out or no network is still
  `PLAIN_TOO_SLOW` or `PLAIN_NO_NETWORK`. Nothing of the answer (status,
  headers, text) reaches the log: the launch check's failure is still one
  line, `the update check failed: <sentence>`. When the check runs, the
  switch, Later and every sentence on screen are unchanged. While no file
  answers, Check now says "Could not check for a new version. Try again
  later." (under GitHub an empty list gave "You have the newest version.").
- **Download** (`safeDownloadPage`, `downloadPageFor`): a page is taken
  only when the address as the browser parses it is exactly what was
  written, starts `DOWNLOAD_PAGE_PREFIX` `https://3dit.meme/`, and goes on
  with `download` and, if any, lowercase words under it
  (`/^download(?:\/[a-z0-9-]+)*$/`, `2673002`), at most `PAGE_MAX` (512)
  characters: so no other host, port, user, dot, `%`, query, fragment,
  trailing slash or other page of the site. A file with no page, or one
  refused, gets the fixed `DOWNLOAD_PAGE` `https://3dit.meme/download`. So
  a newer version always has its Download, in the bar and in the Settings
  row (before, the button was hidden for a page that failed the rule), and
  `openDownloadPage` (`UpdateBar.tsx`) opens only `downloadPageFor(page)`
  through `window.open`, which the window guard hands the browser; the
  page side reads a notice again the same way (`readUpdateFound`).
- **Tests**: `tests/update.test.ts` (the file's shape, its refusals, the
  fallback, the page rule's refusals and caps), `tests/updateMain.test.ts`
  (the exact request, the 4 KiB cap at its boundary, 14 failure shapes,
  nothing of the answer in the log), `tests/updateIpc.test.ts`,
  `tests/appVersion.test.ts`, `tests/renderer/updateNotice.test.ts` (and
  `linkToOpen(DOWNLOAD_PAGE)` equal to `DOWNLOAD_PAGE`, so the guard lets
  the fallback through), `tests/renderer/updateStore.test.ts`; the guard
  test `tests/noOwnerGitHub.test.ts` (`docs/SECURITY.md` §17 (d)). The
  harness's offered page is `https://3dit.meme/download/mac`, not the
  fallback. Read on the harness page only; never from an installed app,
  and the live file only with `curl` (the top block).

**What the session read, for the three** (2026-12-03, evening, at
`075df5c`, the development Mac): `npm run typecheck` exit 0; the full suite
exit 0, Test Files 475 passed | 6 skipped (481), Tests 7737 passed | 67
skipped (7804), the four pieces' tests among them (457 | 6 files and
7486 | 67 tests at `17d677c`); `npm run build` exit 0. On the
**harness page** in the Browser pane (not the app): `__forgeCensus()`
1314 checked, 12 skipped, missing []; `__forgeOverlapCheck()` 119 states,
0 of each fault, at 1100×680, 1440×900 and 1920×1080 (the new states:
`docs/WINDOW.md` §6, last part); the five other checks unchanged. Looked
at on that page at 1100×680: `report-card-tallest` (a long message and
email, the cut note, the failure line, `Copied.`, and Cancel, Copy and
Send uncut inside the card), `update-and-recovery-bars` (the two bars one
under the other, each clear of the title row), `settings-updates-newer`.
**A probe in real Electron** (the session's, on the Mac, from your
Terminal panel: `src/main/log.ts`, `report.ts` and `update.ts` and their
shared modules bundled as they stood at `075df5c`, a hidden window and
channels of its own, a temp userData, a made-up key and names; Electron
44.12.1, Chrome 152.0.7977.169; not the app, not Windows, not a packaged
build): the writer made `userData/logs/main.log` with its start line; a
channel registered after `logIpcFailures` that throws, and one that
rejects, gave the page Electron's usual rejection text unchanged, and the
file `error ipc probe:throws failed: could not open ~/Movies/Bride
5.30pm.mp4 (asked with [key]`, the closing bracket taken with the key; each
failed channel wrote two lines, the wrapper's and Electron's own `error app
Error occurred in handler for '<channel>': …` with its stack (paths as
`~/…`), so a failure costs two of a report's 200 lines; the page's
`console.error` and `console.warn` were written, its `console.log` not,
the event's `level` reading `'error'`, `'warning'` and `'info'`; main's
`console.error` of an Error and an object holding the key was written as
`error app [forge] job 1 failed: Error: ffmpeg could not read ~/Movies/clip
one.mov | at ~/... { key: '[key]' }`; in the whole file the made-up key,
the account name and the home folder 0 times, the media file names kept;
`reportPreview` gave the version, `macOS 26.5.2, Apple silicon` and the
lines, Copy's text held them, and the two made no request. The report
was never sent. The update check, for real, twice (as this app's version
and as `0.0.1`): `GET
https://api.github.com/repos/spyki-a/forge/releases?per_page=20` with
`accept` and `user-agent: 3dit` and nothing else of the app or the
person, `redirect: 'error'`, `credentials: 'omit'`; GitHub answered 200
with an EMPTY list, so both answered `{ kind: 'newest' }`: the project has
no release on GitHub at all (a `v*` tag builds installers as CI artifacts
only). So no notice can show until R7 sets the version below the next
release (the app is `1.0.0`, newer than any `0.x`; 2026-12-08:
`0.1.0-beta.1` since R7, and R9's job makes a draft that you publish,
never run yet) and R9 publishes a
GitHub release (a pre-release counts, a draft does not) tagged `v` + its
version; and the repository must not be renamed without changing the two
addresses, since a redirect is refused. (2026-12-08: the check no longer
reads GitHub; a notice needs only `latest.json` on your storage naming a
newer version, the note "Changed 2026-12-08" above.) **Not run**: the development
app, Show Logs opening Finder, the card in the real window, Send to the
real address, Check now in the real Settings, Windows (beyond CI), a
packaged build. **CI** at `e866905` (this build with the earlier record's
docs and `CLAUDE.md`): run 47229198081, **green on both runners**, read by
the session that evening (`macos-15` job 144691471189, `windows-latest`
job 144691471669; the installer job skipped, as on every push that is not
a `v*` tag; the annotations cannot tell a skipped test from a passed one).

**Left open, for the three**, yours (`docs/CHECKLIST.md` asks three of
them, its fourth decision being `CLIPS.md` §16.143; nothing of it is
answered; the five below are `CLIPS.md` §16.147-151, added 2026-12-03,
later): deploying the receiver (it would add
to the 3dit.meme Pages site the file beside `notify.js`, a `REPORTS` KV
namespace bound in its `wrangler.toml`, the optional `RATE_SALT` secret
and a redeploy; two KV writes a Send, the free plan's daily write limit
not checked; the privacy page may need a line); media file names in the
log and so in a report, and whether the card says so; where "send it
another way" points; keeping both `Report a Problem…` and `Report an
Issue`; the OUTPUT note's "costs a little more than burning them in" now
also shows for a Clean track, which the piece-4 critic measured at about
4× the ffmpeg time (`docs/EFFECTS.md` §66): reword or keep. The session
recommends deploying the receiver (Send is dead without it) and asks
before anything goes onto your Cloudflare; on file names, it recommends
keeping them and saying so on the card. For R7 and R9: the version and the name (`APP_NAME` is `'Forge'`)
and a published release, above. *(2026-12-08: you answered §16.147
(deployed), §16.148 (taken out) and §16.150 (one item, the link in the
card); §16.149 closed with it; §16.151 open *(2026-12-18: the sentence now reads "The export takes
longer than with burned-in captions.", the session's choice in Round 5,
not released; you have not answered on it)*; R7 built, `APP_NAME` is
`'3dit'`; R9 built, no release yet. Later on 2026-12-08 the link left the
card again, `bb480c7`, and "send it another way" points nowhere named
yet.)* Left by the whole review, not built:
`report:send` can send the same previewed report again in a loop (main's
one-at-a-time rule and the receiver's 20 an hour bound it) and
`update:check` has no bound in main, both only if the page's own code
misbehaves; the one-send test fails only by its 120 s time-out; the
receiver's version cap (40) is below `VERSION_MAX` (64); the two error
bodies above. Declined by the fixers: keeping a typed message across a
close; one Escape closing only the topmost sheet (Settings' and the
card's close together); a focus trap in the card; a hold in the harness to
count `Sending…` and `Reading the log…`; a Show Logs fallback; an overlap
state for `You have the newest version.` and for a 64-character version;
a click inside the card closing Settings behind it (Settings' own
outside-click rule; left, harmless); `safeReleasePage`'s early refusal
past 512 characters kept as it was.
Also open: each failed channel writes two lines (left, the second holds
the stack); `withoutUserFolders` may take a few words after a bare
`/Users/<name>` (up to 64 characters, chosen over a surname in the file);
the AI helper's stderr is terminal-only; the KV counter is read then
written, so a burst can pass 20; whether Pages takes the receiver's inner
functions, and the README's `wrangler` flags, unchecked; GitHub's 60
requests an hour without a key make a 403 read as "Could not check for a new
version. Try again later." (2026-12-08: no longer; the check asks your
storage, not GitHub);
`WINDOW_BUTTONS_END`/`BOTTOM` (72×32) set by eye; `e7f473b`'s README named
your local site folder, which `075df5c` removed from the file and the
pushed history keeps (no account and no secret in it; left as it is).
`docs/SECURITY.md` §15 has the requests, the files and the channels in
one place.

**What the session read, 2026-12-08** (for the setup screen, R6 to R10
and R11's two changes; run A `e35b5a7..48bacf0`, run B
`48bacf0..81aab0a`, each piece built by a builder, read by two critics
and fixed by a fixer, then the whole run by two critics and a fixer). At
**`48bacf0`**, the development Mac: `npm run typecheck` exit 0; `npx
vitest run` exit 0, Test Files 482 passed | 6 skipped (488), Tests 7826
passed | 67 skipped (7893) (475 | 6 (481) and 7737 | 67 (7804) at
`e35b5a7`); `npm run build` exit 0. On the **harness page** in the
Browser pane (not the app): `__forgeCensus()` 1347 checked, 12 skipped,
missing []; `__forgeOverlapCheck()` on a fresh page, "126 states read at
WxH, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways" at
1100×680, 1440×900 and 1920×1080; BestClips ok, TileFile ok with 77
checked, Look ok (15 of 15), CaptionLooks ok, Foldout ok; no setup card
open on a fresh page. Looked at on that page at 1100×680: `setup-card`,
`setup-card-tallest` (the header's X, the red failure line above the
foot, `Downloads keep going after you close this.` and Later all in view,
the body scrolling) and `report-card-tallest` (the GitHub line above
Cancel, Copy and Send; the new could-not-send sentence). `build/icon.png`
looked at: the blue "3" of bars on the dark rounded tile. **A probe in
real Electron** 44.12.1 (the session's, on the Mac: the real log writer,
the channel wrapper and the console capture bundled from `src`, a window
and channels of its own; not the app, not Windows, not a packed build):
three failing channels (a Mac path with spaces, an apostrophe and
brackets; a Windows `D:\…\A001_C002.R3D`; a `\\NAS\…` share), a page
console error with a bare name, the bundled ffmpeg's own words about a
broken `.mov` and a `.NEF`, a main console error: in `main.log` none of
the fifteen personal words, no key, no account name; the marks
`[file].mov`, `[file].r3d`, `[file].mp4`, `[file].nef` and `[file]`; the
app's own code line `…/app.asar/out/main/index.js:12:5` and a plain info
line kept; each failed channel still two lines, both clean. A raw line
appended as an earlier build would have written it came back from
`lastLogLines` as `… ffmpeg: [file].mov: No such file or directory`.
`reportText` (Copy) held no email, the Send body did. Frames of files
outside the app's code (the probe's own) read `at [file]`. "(asked with
Bearer <key>)" still loses its closing bracket (known since 2026-12-03).
At **`81aab0a`** (`81aab0a964cbc226377686c12779dc40bce8666f`), before the
push: typecheck exit 0; the suite exit 0, Test Files 491 passed | 6
skipped (497), Tests 7930 passed | 67 skipped (7997); the build exit 0,
each written to a file and its exit code read first; the harness page
UNCHANGED from `48bacf0`, as expected (run B adds no on-screen line):
1347 checked, 12 skipped, missing [], the 126 states at the three sizes
with no fault, the five other checks ok. Read by eye: `docs/TESTERS.md`
whole; `ci.yml`'s diff; `build/entitlements.mac.plist` (four keys, each
true); `build/icon-mac.png` (the same "3" with a clear margin all round,
1024 × 1024); `scripts/release-tag.mjs`; GitHub's API answered 200 for
`actions/download-artifact@v7`. **Not read by anyone**: anything of a
packed app (no installer has been built from these commits; the
development Mac never packs), the Mac signature step (a manual run's),
the release job (a tag's), gh's real "release not found" words,
SmartScreen, Gatekeeper, the microphone prompt, the Dock icon, the
taskbar button, the uninstaller, the setup card and the Report card in
the real window, Send from the app. Nothing was tagged, uploaded or
published. **CI**: at `48bacf0` (run 48131332876) `windows-latest` (job
147707994466) passed, `tests/integration/logFileNames.int.test.ts`
against the 2018 ffmpeg among it; the `macos-15` job (147707995009) was
cancelled by GitHub before it started, for runner capacity ("The job was
not acquired by Runner of type hosted even after multiple attempts"), so
there is no macOS CI reading of `48bacf0`. At `81aab0a` (run 48164016488)
`windows-latest` (job 147823874343) passed, with the libass notice in
R6's note; `macos-15` (job 147823873899) failed in one file only,
`tests/integration/macSignatureCheck.int.test.ts`, nine of ten cases, on
`cp: …/node_modules/electron/dist/Electron.app: No such file or
directory` (`npm ci` left Electron's binary out on the runner; the
signing script was never reached); the installer and draft release jobs
were skipped, as on every plain push. The session's `252e8f9` fetches the
binary on the Mac leg before the suite (`docs/REFERENCES.md`). At
`252e8f9` (run 48184928230) `windows-latest` (job 147897317539) passed;
the installer and draft release jobs were skipped; `macos-15` (job
147897317197) failed on ONE assertion: nine of `macSignatureCheck.int`'s
ten cases passed, and the tenth (library validation on, the entitlement
check blinded) started on the runner, "expected +0 to be 1" at its line
158, so the runner does not enforce library validation (R8's note). The
session's second fix, `25aedcc` (pushed 2026-12-08), asserts that refusal
only off CI; its CI reading was not in at the time of this record.
Read later the same day: at `25aedcc` CI was green on both runners
(`windows-latest` job 147910956346, `macos-15` job 147910956908; the
installer and draft release jobs skipped), the first macOS pass since
`e866905`. The Mac job's notice "mac signature: the start with library
validation on" reads "NOT refused (the script's exit 0); System Integrity
Protection status: disabled.": so it is measured that the `macos-15` runner
has System Integrity Protection off and starts an app whose library
validation is on, which the development Mac (protection on) refuses.

**Left open, 2026-12-08** (each fixer's "open" and "declined", and both
whole reviews', where no later commit closed them):
- Yours, none blocking the build: the pack v2 upload and the manifest's
  move; whether `assets-v1` comes down; Settings > Actions > Workflow
  permissions at "Read repository contents" (the test and package jobs run
  with the repository's default; top-level `permissions: contents: read`
  was declined to keep the plain push run unchanged); the sticker pick;
  a privacy-page line about reports and the update check, and the site
  serving its own `wrangler.toml` and `README.md`; your Publish of the
  draft. *(Later on 2026-12-08: the upload and the move are done; Publish
  announces nothing now, the draft being the archive; the top block of
  2026-12-08/09 has what is yours today.)* `CLIPS.md` §16.143: the session's recommendation (keep the rule:
  a key only over https or to this computer) is in force unless you say
  otherwise.
- Kept by the session (run A's open questions): Settings' sub-heading
  "OpenAI-shaped server — LM Studio, llama.cpp, or a hosted API", also on
  the setup card; the `[forge]` tags in log lines (a rename is after the
  beta); the setup card opening by itself running Settings' model-server
  check once.
- The log: the known limits above; a raw-message cap before redaction
  (declined: a cut before the keys are taken out could split a key; the
  cost on long slash runs is not new); the half-eaten Windows `ffprobe.exe`
  path and the huggingface address paths (declined, cosmetic, the safe
  direction); a rooted path with no extension takes the app's words after
  it up to the line's end (run A piece 1's fixer, open; the safe
  direction).
- The name: a lowercase "forge" scan of string literals (declined: its 16
  hits are code names and log tags); test fixtures still naming a `Forge`
  data folder (left until next touched); the icon test re-implementing
  electron-builder's root loop (declined, low value).
- The setup card: native menu accelerators still act under it; no face
  for a ready helper that lacks the method, no state for the helper
  installing on the card, no `setup-card-unchecked` overlap state; the
  name `Show the setup list` (kept); Escape on the card while Remove's
  confirm is open (as Settings); `Comes after the AI helper.` while the
  helper starts (kept); the "API" and `HTTPS_PROXY` words in Settings'
  reused lines (declined by the setup piece's fixer: rewording them changes
  Settings).
- The pack: a listed face is checked by name, not content (a sha256 per
  `PACK_FONTS` record declined: the pack fixtures would need rebuilding
  around the Noto faces); `.dfont` not recognised by its bytes; licences
  beyond fonts (emoji, titles, transitions) unexamined; the titles name
  "DejaVu Sans", which no pack ships; a project naming an excluded family
  loses it on v2; a render's fonts folder chosen at `render:start`, so a
  Remove of the library while a render waits makes that one export fall
  back.
- Signing and the release: the package job's "Report what the package
  contains" step looks for a lowercase `resources` folder, so on the Mac
  it most likely reports it missing (older than this work); ffmpeg,
  ffprobe and sharp re-signed under the hardened runtime, exercised only
  by a real export; `allow-unsigned-executable-memory` kept (narrowing it
  needs a measured start); no single-instance lock on Windows (no
  `requestSingleInstanceLock` in `src`; after the beta) *(2026-12-16: a
  packaged app now takes the lock, `a819484`, Round 1 of `docs/POLISH.md`,
  built for 0.1.0-beta.2 and not released; the development app takes
  none)*; a re-run in the
  seconds around your Publish
  would set the release back to a draft (the edit path passes
  `--draft`; 2026-12-08: harmless now, the draft being only the archive); gh finding a draft by its tag on a re-run, unmeasured;
  notarisation.
- The guide and the hints: "Choose a model in the Director settings" is
  stale wording (the settings are Settings > Model servers) *(2026-12-19:
  from 0.1.0-beta.2 it reads "Choose a model in Settings > Model
  servers.", Round 7 item 7.22, `4577b36`, not released)*; LM Studio with
  its server on and no model loaded still answers with words about the
  key; the guide's comment strip is a regex (a false failure, never a
  false pass); the H1 repeats the release's title (kept); Ollama never run.

### R12 — Clean-machine smoke test, both platforms · two days plus what it finds

No installer has been built since 2026-09-19 — the package job runs only by
hand or on a tag — so no installer contains any Phase C work; the only
recorded install is Windows at a3b71bb. Build from HEAD, install on a clean
Mac and on the Surface, add the pack, Direct with a song and a model, export,
play. This settles the Director over IPC with a live model, the moments on
the Surface's GPU, the Surface's look-pass wait and memory, and the AI
helper's Install from Settings on both (`CLIPS.md` §3a.9's clean Mac and
Surface runs are the same machines, so do them together). *(The Mac
`python3` dialog question is gone: since 2026-10-14 a packaged app never
starts a Python from PATH.)* What it finds goes back into R2.

*(2026-12-08: what R12 now is, the session's reading after runs A and B;
nothing of it is done or agreed. Superseded in its order and its
installers' source by the note of 2026-12-09 below.)* Every build step before it is built,
and no installer has been built from them. In order: your one yes for
two actions, the upload of pack v2 as `assets-v2` on
`spyki-a/forge-assets` and a manual CI run; the session then checks an
unauthenticated fetch of v2, its bytes and its sha, moves
`BUILT_IN_MANIFEST`'s library record to v2, changes both "57 MB" in
`docs/TESTERS.md` to 52 MB, runs the suite and commits, and the manual
run (Actions > CI > Run workflow on main) is started on that commit; its
Mac signature step is read ("entitlements: all 4 present and true, on the
app and its N helpers", node mode saying 44.12.1); then your pass through
the final check list, once on the Mac and once on the Surface (neither
is a clean machine: the list's "Before you start" says what that weakens),
on the INSTALLED app from that run's installers; the fixes it finds, and
your corrections to `docs/TESTERS.md`, before the tag (the release reads
the guide at the tag); then, on your word, the tag `v0.1.0-beta.1`, its
run read (the tag check, both installers, the Mac step, ONE draft
pre-release; an annotation "Could not read whether …" means gh's real
words differ, fix the grep and re-run), and your Publish. What only that
pass can show (run B's whole review): a download's first open on the Mac
(the refusal's words, Open Anyway, and "damaged" if it comes,
`docs/PACKAGING.md`'s triage), the Dock icon's size, the microphone
prompt and a take with sound, Edge's hold-back, SmartScreen, the
installer's **Only for me** page, one taskbar button, the setup card on a
new data folder, a first export, the caption faces Pop and Bold centre in
their own faces with the pack, LM Studio on Auto, Send reaching the
receiver, Show Logs, the uninstaller removing only `%APPDATA%\3dit\python`,
`3dit.exe` › Properties › Details (`Copyright © 2026 3dit` as
`electron-builder.yml` has it; run A's name fixer gave Product version
0.1.0.0 and File version 0.1.0.1, the check list's writer read
electron-builder as leaving the file version the bare `0.1.0-beta.1`
without a build number, and neither was read on a built exe: the list's
step 37 asks for both fields as they stand), whether the app starts on a
clean Windows without the VC++ runtime, whether the x64 app starts on
Windows on Arm under emulation, a CI installer's `resources/assets`
holding only the four tracked files *(2026-12-24: from 0.1.0-beta.2 also
the app's own 78 props, `assets/app_props/*.png`, `16eaaf8`;
`docs/PACKAGING.md`)*, and, once a second beta exists, the update bar. The list is
`docs/CHECKLIST.md`, written after this record.

*(2026-12-09: what R12 is after the move off GitHub, the session's
reading; the top block of 2026-12-08/09.)* The one yes is answered and
done (pack v2 up, the manifest on it at `4baaa71`, the manual run
48201968067 green with the Mac signature step passing on a real pack);
that run's installers are superseded, and none has been built since the
move. The installers for your pass now come from your storage: the
session puts them at `https://downloads.3dit.meme/releases/<version>/`
and you take them from `https://3dit.meme/download` once you have made
it, or from the two addresses the session gives you, in a browser, as a
tester would. `docs/CHECKLIST.md` was brought to that on 2026-12-09
(`50cf8fb`): its download, report, update and library steps. The order
now: the nine small fixes of `docs/PRODUCT.md` §7 (approved 2026-12-09,
being built; 2026-12-09, later: built, `8614c95..9e3d294`, pushed at
`e56fff9`, the top block of 2026-12-09); the final installers on your storage (a manual run at the
commit after the nine, no tag; the session puts its two artifacts at
`releases/0.1.0-beta.1/` with `scripts/publish-downloads.mjs`, dry run
first; the session's decision of 2026-12-09, the top block, written out in
`docs/PACKAGING.md`, "Off GitHub", "beta.1's installers"; this note first
called it not yet settled); your one pass through the check list on both
machines from that download; for each fix, a new commit, a new manual run
and the publish script again over the same two addresses, and the
affected steps checked again; then your word for the tag `v0.1.0-beta.1`
on the commit you checked, whose run makes the draft (the archive) with
its own second build. That pair is not put on the storage: testers get
the bytes you checked. From beta.2 on, release day is R9's "Changed
2026-12-08" order. "Once a second beta exists, the update bar"
above now means a `latest.json` naming it.

### R13 — The rest of C4: glitch and liquid · two to three days

Two new `MomentKind`s on the rails the four have (PLAN.md §7): **glitch**
— a seeded RGB split, block displacement and stutter for Energy and Trailer
drops — and **liquid** — a ripple or ink displacement for Fashion and
Wedding sections. Each is a shader in `momentCanvas.ts`, a parameter curve
in `render/moment.ts` that is exactly the two shots at t = 0 and t = 1, a
`MOMENT_SECONDS` row, a recipe placement, `tests/moment.test.ts` cases, the
harness check, a render check, and a render of the real serum ad. Then the
Opus review, as for the four.

### R14 — The beta.2 list · two and a half to four and a half days

Things testers will notice but can follow the first installer:

- Publish `sfx-cinematic` from the Freesound originals with the CC-BY
  credit; without it Wedding highlight has no swell (needs your sign-in).
- The Director offers the library pack when the catalogue is empty.
- Pool reorder: the Director casts pictures in import order.
- Auto-pick the model a server lists (the default is `''`); a Cancel for
  Direct. *(2026-12-19: the lone-model pick and a Stop for Direct are
  built in Round 7 of the fine-tuning, `4577b36`, for 0.1.0-beta.2, not
  released; the Stop ends the waiting, not the model's work.)*
- Notes show slot ids; Clear drops hand edits without asking; the brief is
  not saved with the project. *(2026-12-19: notes name a picture by its
  file's name from 0.1.0-beta.2, Round 7, `4577b36`, not released; the
  Clear and the brief stay open.)*
- HEIC through `sips` on macOS. *(2026-12-18: built in Round 6 of the
  fine-tuning, `8c483ec`, for 0.1.0-beta.2, not released; Windows still
  refuses HEIC, with one plain sentence.)*
- Telugu and Hindi headline capacity, and a Telugu font (the library has
  none; Poppins and Teko cover Devanagari) — a blocker if the testers are
  Telugu studios. **Captions too, measured 2026-10-13 on M0's exit links**
  (`CLIPS.md` §3b.9, `EFFECTS.md` §51): the "pop" style's Anton has no
  Devanagari or Telugu, and of the 88 fonts in `assets/fonts` only Poppins
  Black and ExtraBold (94 of the Devanagari block's 128 code points) and
  Teko Bold (93) carry Devanagari, none Telugu. On the Mac libass falls back
  through CoreText to Kohinoor Devanagari and Telugu, and since `2ead680`
  shapes them right (conjuncts joined, the i-matra first); on Windows the
  2018 build has no CoreText, and both its fallback font and whether its
  libass has HarfBuzz are unmeasured — the next push's `captions.int` line
  answers the second. **Measured 2026-10-27 on the Surface** (`CLIPS.md`
  §6.15, `EFFECTS.md` §61), by `graphic.int`, not the `captions.int` line:
  letters in a system face (not named in the report), unshaped at
  `shaping=complex`, so the build does not shape Hindi or Telugu (the
  Telugu row, drawn in a face installed on Windows, settles it: `CLIPS.md`
  §6.15); the route for those captions is `CLIPS.md` §16.66, answered
  (a) on 2026-10-27: the canvas bake for those tracks on both platforms,
  the whole track.
  **Decided 2026-10-21** (`CLIPS.md` §16.63, D10 of the
  graphics research): bundle Noto Sans Devanagari and Noto Sans Telugu
  (OFL, the licence of the pack's Google fonts) and have a Hindi or Telugu
  transcript's captions and graphics name them, so both platforms draw the
  same letters instead of whatever each system falls back to (the
  captions are to name them through the canvas bake's font chain, since
  under `CLIPS.md` §16.66 (a) a Hindi or Telugu track will be the bake's,
  libass only a failed or empty bake's fallback; the `\fn` tags are
  dropped; not built yet — built 2026-10-29, below). Built in
  `CLIPS.md` §6.20, before step 3's phase-1 Indic render check, with a
  render check on both builds; this item's half day is counted there, once,
  with the quarter day the route of `CLIPS.md` §16.66 (a) adds beside it
  (0.75 in all, 2026-10-27).
  The two Regular files are to be committed under `assets/fonts/`, each with its
  own OFL text beside it (`.gitignore`'s `/assets` narrowed to let exactly
  those four files through), so CI's libass draws them too, and main's scan
  also lists them when an asset pack's root is the one scanned (`CLIPS.md`
  §6.20). R6's rule holds for them: a licence file beside every family.
  **Built 2026-10-29/30** (`CLIPS.md` §6.20's second Built note;
  `EFFECTS.md` §61's three dated subsections): the four files are tracked
  (`6bc8b07`: Noto Sans Devanagari v2.007 and Noto Sans Telugu v2.005,
  hinted Regular, from the Noto project's own releases, with their OFL
  texts; `tests/appFontFiles.test.ts` holds R6's rule for them), every
  catalogue lists them wherever it scans and the Library's "empty" no
  longer counts them (`9a0f232`), the canvas painter's chain names them
  after the clip's face and every text site the plan lists loads the face
  the words need (`8932535`, `00b42b4`), and a Hindi or Telugu track is
  the bake's on both
  platforms with the "unshaped" notice on Windows for a failed or empty
  bake (`f77fd29`, `ae3e48f`). **Not as this item read for libass**: on
  the Mac libass still falls back through CoreText to Kohinoor whether or
  not the Noto files are in its fontsdir (measured 2026-10-29: 0 of 108
  Indic frames change with them removed; the fontsdir serves a face a
  style names, not the fallback), and the Windows build's fallback face is
  still unmeasured. The same letters on both platforms come from the bake,
  not from libass. **Still yours**: the render check in the development
  app on both builds, M0's exit run on the two Indic links (then once more
  with the route's script test put back), the Surface's reading of the
  Windows `captions.int` notice, Electron's own `document.fonts.check`,
  and the paper clip's font chain (`src/renderer/src/paperCanvas.ts`,
  `src/shared/render/paperPaint.ts:79`), which names no Noto face and is
  outside §6.20's list of sites.
- **A pack's faces never reach libass.** Found 2026-10-29 while building
  the Indic fonts (`CLIPS.md` §6.20, "A gap found, outside this step"):
  libass takes one `fontsdir` (`src/shared/render/plan.ts:103`, the
  `:fontsdir=` argument built at `:1932`, from `fontsDir()`,
  `src/main/fontsDir.ts:17`), and that is the app's own
  `assets/fonts` whether or not an asset pack is installed, so on a
  machine with a pack a burned-in caption in one of the pack's faces is
  drawn by libass in a system fallback, while the preview and the canvas
  bake, which load from the catalogue, draw the pack's face. Found by
  reading the code, not measured in an export. The fix is a fontsdir that
  reaches the pack's fonts as well (a merged folder, or the scanned root's
  `fonts/` beside the app's), with a render check on a machine with a pack
  installed; the beta's installs all have a pack, so it is this list's.
  *(2026-12-03, later: met again by the caption faces' builder and both
  critics, `259e62b`, and confirmed by the session reading
  `src/main/fontsDir.ts`: in an installed build libass's folder is
  `resources/assets/fonts`, where a CI-built installer ships only the two
  Noto faces, so the library faces libass finds in development (Pop's
  Anton, Bold centre's Bebas Neue, Paytone One) may burn in a fallback
  face there. Not built; the two ways are `docs/PACKAGING.md`'s note of
  that day; it needs a reading on an installed build. Folded into R6 by
  the session the same day, R6's note; `CLIPS.md` §16.152.)*
- Single-instance lock; a "new version" check against the release page.
  *(2026-12-03, later: the version check is built as the update notice,
  R11's third note; the single-instance lock is not.)* *(2026-12-16:
  built by Round 1 of `docs/POLISH.md`, `a819484`, in a packaged app only;
  for 0.1.0-beta.2, not released.)*
- Keep or drop the meme packs from the manifest.
- **Cmd+C with nothing selected copies nothing, anywhere in the window.**
  Seen 2026-10-22 in the development app on the Mac (`CLIPS.md` §6.15's
  phase-0 runs): with no clip selected, Cmd+C inside a text area copied
  nothing, and DevTools' `copy()` did not reach the clipboard either; the
  console's Save as… had to stand in. The Edit menu's Copy is the app's own
  (`src/main/menu.ts:156-175`: `CmdOrCtrl+C` sends `copy` to the store and
  is `enabled` only with a selection, not `role: 'copy'`), so with nothing
  selected macOS finds a disabled accelerator and swallows the keystroke
  before any text field sees it. Not yet measured in the app's own fields
  (a caption's text, a name): if it holds there, the fix is to fall through
  to the focused field's native copy when the store has no selection, with a
  test over the menu's enabled states. *(2026-11-25: the paste fix,
  `7553972`, `src/main/menu.ts` `editSubmenu`: while a text box has the
  keyboard (`textFocus`), Copy, with Cut, Paste, Delete and Select All, is
  Electron's role and acts on the box, selection or not; without one it is
  the store's, as before; `tests/editMenuText.test.ts`. The user's word in
  the development app on the Mac was on pasting a link; Copy in a text
  box, and the DevTools console's `copy()`, were not read. The item's
  place in this list is unchanged.)*

---

## 3. After the beta

The full C5 bars (blind preference on real photos, the eyes, the hero, the
reference spots, more models); the remaining degraded-mode renders of
PLAN.md §9; Director work not drawn yet (the Energy and Trailer treatments,
moments over backdrops, kinetic-type, L-cuts, lyric cards, video-slot
looks); cache pruning for the converted stills; Windows signing;
auto-update; Intel Macs; credits; mask tracking; the pro-editor gaps in
COMPARISON.md; the open sheets in SHEETS.md. Stale docs to fix as they are
touched: PLAN.md:8, LLM.md:435, PACKAGING.md, SHEETS.md ⑪,
REFERENCES.md:154.

**Added 2026-11-15:** captions as items on the timeline, so that one
caption or one word can be changed or removed there (`CLIPS.md` §16.76;
not designed, not estimated). Today one word is corrected with the
Transcript tile's **Edit** (`WHERE-THINGS-ARE.md`). The parts of
`CLIPS.md` moved after the beta on 2026-11-14 are listed in the top
block.

**Added 2026-11-18:** traditional keyframing (a path drawn on the
picture, a bezier graph, a multi-point speed graph), by the session's
recommendation; the user did not object and has not confirmed it
(`CLIPS.md` §16.86). Not designed, not estimated.

**Added 2026-11-27:** the MP3 320 / 128 bitrate choice for a link's
sound, the user's word that evening: "not required will do it later after
beta" (`CLIPS.md` §16.113). Not designed, not estimated; what it would
take is in that entry.

**Added 2026-12-01:** the saved template, `CLIPS.md` §10's second bullet,
as the user defined it on 2026-11-25: a recipe for Clip it only, the clip
maker section's lane 5, "Save as my recipe" (`CLIPS.md` §16.111). The
user's decision of 2026-12-01: "im thinking of holding this. feature after
beta", then "we will hold it, do the record for the lanes 3,4, and fix
please". Not built; a read-only map and a design were
made, their four questions unanswered (`CLIPS.md` §16.111's note of that
date). Counted at `CLIPS.md` §10's 2.5 days in §2's tables (the session's
estimate for the lane is 2).

**Added 2026-12-03:** the security review's list for after the beta,
brought up to date by the fixes' whole review (`docs/SECURITY.md` §11;
none of it made worse by the fixes). Among it: one sender check on every
channel the page calls; Electron fuses and signing (with R8); the keys at
rest in `safeStorage`, its migration carrying the key's address; and
yt-dlp pinned to a version and hash. Also there: the bridge's channels
that read or write any path, the hosted voice key's address binding
(before the first-run setup screen gives it a box; 2026-12-08: the setup
card was built with no key field of its own), and narrowing what
the media address accepts once the probe has run on Windows. Not
designed, not estimated; the accepted list is beside it.

**Added 2026-12-03, later:** what the build of that day left, by its
whole review (`cae2057..075df5c`; R11's "Left open" note), not built.
`report:send` can send the same previewed report again in a loop
(bounded by main's one-at-a-time rule and the receiver's 20 an hour) and
`update:check` has no bound in main, both only if the page's own code
misbehaves; the one-send test fails only by a 120 s time-out; the
receiver's version cap (40) is below `update.ts`'s `VERSION_MAX` (64);
the voice server's and Ollama's error bodies (`src/main/voice.ts:208`,
`src/main/director.ts:401`) now reach the log, so a local voice server's
refusal could put narration text there. Unmeasured: the 2018 Windows
libass's matching rule (the Surface, with the font library copied in:
`tests/integration/libassFaces.int.test.ts`, the top block's try 9), and
a committed fixture of the font name records so CI and the Surface can
check the face table; an overlap state for a long version text; the
`WINDOW_BUTTONS` box (72×32, set by eye, not measured). Not designed,
not estimated.

**Added 2026-12-08:** what the builds of that day left for after the beta
(run B's whole review, its "after the beta" line; §2's "Left open,
2026-12-08"), not built: the log cleaner's gaps (titles, names with
spaces) and the `[forge]` tags in log lines (a rename, the session's
call); a sha256 for each `PACK_FONTS` record; licences beyond fonts
(emoji, titles, transitions); the "DejaVu Sans" the titles name and no
pack ships; a single-instance lock on Windows; the stale words "Choose a
model in the Director settings" *(2026-12-19: fixed in Round 7, `4577b36`,
for 0.1.0-beta.2, not released)*; the Mac report step's lowercase
`resources`; a render's fonts folder chosen when its job starts rather
than at `render:start`; notarisation (the fee stays deferred); a real
Ollama run, recorded in `EVAL.md`. Not designed, not estimated.
*(2026-12-16: the single-instance lock is built, `a819484`, packaged app
only, for 0.1.0-beta.2, not released.)*

**Added 2026-12-09:** what the nine left for after the beta (the top block
of 2026-12-09, from the build agents' reports), not built: Strip flashes
back as "Flash accents" inside Beat sync (`docs/PRODUCT.md` 6.3; hidden, not
removed, `WHERE-THINGS-ARE.md`'s Shelf); Narration; the depth bake measured
on Windows (the 11 to 14 seconds are the Mac's, `docs/PARALLAX.md` §5);
"Looked in {root}" showing the asset folder's path on a fresh install's
Transitions drawer *(2026-12-19: gone, built in Round 8 of the
fine-tuning, `3b8b1b6`, for 0.1.0-beta.2, not released)*; a census that checks more than row to source (today it
checks only that); yt-dlp pinned to a version and hash (already in
`docs/SECURITY.md` §11). Not designed, not estimated.

## 4. Done means

- A tester on each platform has installed the release build, directed an
  ad with a song and a model, exported it and played it, and the log file
  shows what happened.
- Every step above is marked DONE here with its commit, its test and its
  render check.
- `EVAL.md` carries at least one rating row, and the guide tells a tester
  how to add theirs.
- *(Added 2026-12-03, the session's addition.)* Your two try lists of
  2026-12-03 (tries, not exits; the top block: day one's eleven steps with
  the Surface's, and the security fixes' ten) are what a tester's run can
  be checked against; what they find is fixed or listed here. The
  packaged app's `Origin` and `Referer` on the Surface are still to be
  read (`docs/SECURITY.md` §7). *(2026-12-03, later: and this build's
  eleven, the top block's "2026-12-03, later"; the short form of all three
  is `docs/CHECKLIST.md`. The log file the first point names is built.)*
