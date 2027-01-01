/**
 * The overlap check (the clip maker's layout, piece 4): controls that sit on
 * one another, or are cut off, read off the page state by state. The user,
 * 2026-11-27: "in some spots when i click on the current clip or any element
 * its own custom setting is overlapping in the menu bar option … as we are
 * building we should see the tiny spots too".
 *
 *   void window.__forgeOverlapCheck()                    → starts a full run
 *   window.__forgeOverlapLast                            → { running, done, of, result? }
 *   await window.__forgeOverlapCheck({ states: ['url-link'] })   → one state, read at once
 *
 * For each state it stands up (the census's own recipes and homes, through
 * census.ts `standCensusState`), it reads the header's row, the whole left
 * column, the fold-out panel, the canvas bar, the tool strip and the transport,
 * and reports:
 *
 * - OVERLAPS: two visible controls whose boxes share more than one pixel each
 *   way (`overlap`), or one wholly inside the other (`inside`), neither holding
 *   the other in the DOM.
 * - COVERED: a visible control whose centre `elementFromPoint` answers with an
 *   element that is neither it, inside it, nor around it.
 * - CUT OFF: a visible control running past its nearest clipping ancestor
 *   (overflow hidden or clip) on a side that ancestor does not scroll — and,
 *   the same rule, a SCROLL BOX running past its own nearest clipper (a list
 *   with no `min-h-0` grown taller than the Panel that clips it: the controls
 *   at its foot can never be scrolled to, though each sits inside a box that
 *   scrolls). The control inside a scroll box is never measured past it: rows
 *   scrolled out of view are how a list is.
 * - SIDEWAYS: an element of the left column or the panel whose scroll width
 *   runs past its width by more than a pixel.
 *
 * "Visible" is a control with a box, some of it on the window, and some of it
 * inside every scrolling or clipping box around it: a row scrolled out of its
 * list is not looked at (its centre would answer with whatever is in view).
 *
 * LEFT OUT: the Preview, the timeline and the Curve tray are outside the
 * regions read (the picture's own overlays and handles, the timeline's lanes,
 * clips and handles are drawn over one another on purpose); anything inside
 * an open full-window picker (position fixed). Pickers and overlays (the clip
 * menu) are not states this check opens, with one kind
 * of exception: a card drawn over the whole window that a state names
 * (`OverlapState.card`: Settings, Help > Report a Problem…'s), which is then the ONE
 * region read, its insides read though it sits in a fixed layer. `BY_DESIGN` is
 * for a deliberate overlap the first runs on the page find, each with its
 * reason, and it excuses only the overlap PAIRING: a control it names is
 * still reported covered, cut off or sideways. It is empty: the two the
 * design expected are not overlaps (a tile's busy badge is a span inside the
 * tile's button, never a control; the transcript rows' Start and End handles
 * sit in their own w-3.5 gutter column beside the row's buttons).
 *
 * `{ plant: true }` proves the check on the page itself, where jsdom cannot:
 * it puts seven made-up layouts at the top of the left column (four faults,
 * three clean), reads the page once, takes them out, and says whether each
 * fault was found and nothing clean was (`judgePlant`).
 *
 * Three states (`left: 'widest'`) drag the left column to its 45 % limit
 * through the Panel's handle (leftColumn.ts) before reading and put it back
 * after: the right column at its narrowest, where the transport row and the
 * canvas bar have the least room. Otherwise only the window's size varies.
 *
 * It puts the page back as it was when done (the census's `restore`), unless
 * `keep` is passed, which leaves the last state on screen to look at.
 */

import { HOMES, censusPage, frames, standCensusState, toolHomeOf, windowRegions } from './census'
import { SHELF_TOOLS } from '../components/shelf/tools'
import { LEFT_MAX, leftColumn } from '../leftColumn'
import { OVERLAP_SLACK_PX, boxFrom, collisions, heightOf, measurable, intersect, pastEdges, sideways, widthOf, type Box } from './overlapGeometry'
import { windowButtonsBox } from '@shared/windowButtons'

/** One state: a census recipe, then the homes opened in turn, then what must be on screen before it is read. */
export interface OverlapState {
  state: string
  needs: string
  homes: readonly string[]
  /** The Trimmer dock must be on screen (a clip selected). */
  dock?: boolean
  /** The fold-out panel must show this face. */
  foldout?: 'clips' | 'transcript'
  /**
   * On the Transcript face, whose words must be drawn, and drawn as words —
   * not the line for nothing yet. The tab can be open on the OTHER transcript
   * (a page left with a link's words by an earlier kept run shows them over a
   * selected clip's): a state named for the clip's transcript and Find
   * graphics would then be read clean off the link's rows.
   */
  words?: 'link' | 'clip'
  /**
   * Read with the left column dragged to its limit (LEFT_MAX), put back after:
   * the right column at its narrowest, where the transport row and the canvas
   * bar have the least room. Only window SIZE varied otherwise.
   */
  left?: 'widest'
  /**
   * A card drawn over the whole window (position fixed): this selector's
   * element is the ONE region read, in place of the window's, and what is
   * inside it is read though the card sits in a fixed layer (everything else
   * is under the card's backdrop, so it would all read as covered). Help >
   * Report a Problem…'s card is the first; its recipe opens it.
   */
  card?: string
  /**
   * The bars at the window's top (the recovery bar, the update bar): each
   * named here must be on screen after the recipe, and nothing with words
   * and no control may sit where a Mac draws its window buttons
   * (shared/windowButtons.ts `windowButtonsBox`: read only where the page
   * says it is a Mac's, as the harness's is), reported as an overlap with
   * "the window buttons".
   */
  bars?: readonly ('recovery' | 'update')[]
}

/** The Shelf tools' homes, as the census names them. */
const TOOLS = SHELF_TOOLS.map((tool) => ({ id: tool.id, home: toolHomeOf(tool.id) }))

/**
 * The states, in order. Each is a census recipe (so it is the same state the
 * census counts in) and the homes to open over it.
 */
export const OVERLAP_STATES: readonly OverlapState[] = [
  { state: 'shelf-home', needs: 'none', homes: ['shelf'] },
  ...TOOLS.map(({ id, home }) => ({ state: `tool-${id}`, needs: 'none', homes: [home] })),
  // The Upload tile while files are imported: the "Importing 300 files…" line between the Upload button and the MEDIA heading (Round 6 item 5).
  { state: 'pool-importing', needs: 'pool-importing', homes: ['upload'] },
  // A pool thumbnail saying "No preview" for a video this computer's preview cannot show (Round 6 item 1).
  { state: 'pool-no-preview', needs: 'pool-no-preview', homes: ['upload'] },
  { state: 'pool-cutouts-left', needs: 'pool-cutouts-left', homes: ['upload'] },
  // Beat sync's line under Add music when the song was imported only (shared/edit/addMusic.ts): the longer and the shorter.
  { state: 'beat-sync-music-held', needs: 'add-music-held', homes: ['beatsync'] },
  { state: 'beat-sync-music-no-track', needs: 'add-music-no-track', homes: ['beatsync'] },
  // Grid split's line under Build grid with a song and the AI helper not installed, the longest it says (Round 7 item 20).
  { state: 'grid-split-no-helper', needs: 'music-clip-no-helper', homes: ['gridsplit'] },
  // Another maker building: the "Wait for … to finish" line under each build button (Round 7 item 2), Beat sync's naming the Director.
  { state: 'build-waits', needs: 'reel-building', homes: ['onephoto', 'gridsplit', 'filmstrip', 'director'] },
  { state: 'beat-sync-waits', needs: 'director-asking-more-room', homes: ['beatsync'] },
  // Beat sync with videos in it: the numbered tiles, the pace, and each line it can say.
  ...['videos', 'mixed', 'out', 'heard', 'short', 'long', 'looking', 'built', 'no-beat', 'many'].map((face) => ({ state: `reel-${face}`, needs: `reel-${face}`, homes: ['beatsync'] })),
  // And a piece of the reel selected: the Moment bar over the waveform.
  { state: 'reel-piece', needs: 'reel-piece', dock: true, homes: ['beatsync'] },
  // A clip selected: the Trimmer dock under the Shelf, alone and under the tiles that share its column.
  { state: 'dock', needs: 'video-clip', dock: true, homes: ['shelf'] },
  { state: 'dock-url', needs: 'video-clip', dock: true, homes: ['url'] },
  { state: 'dock-transcript', needs: 'video-clip', dock: true, homes: ['transcript'] },
  // The Transcript tile while its clip is transcribed: Transcribe, its per cent's place and its X on one row beside the picture (Round 6 item 9).
  { state: 'dock-transcribing', needs: 'transcribing', dock: true, foldout: 'transcript', homes: ['transcript', 'foldtranscript'] },
  // Find graphics asking the second of five windows: the counting button and its X on one row (Round 7 item 12).
  { state: 'transcript-finding-parts', needs: 'transcript-finding-parts', dock: true, foldout: 'transcript', homes: ['transcript', 'foldtranscript'] },
  { state: 'dock-library', needs: 'video-clip', dock: true, homes: ['library'] },
  // Round 8's pack rows in the Library: Remove's question with Remove it and Keep it (and the held pack's longer one),
  // the held packs folded into one Coming soon row, and Finishing… while main rescans after an install.
  { state: 'packs-remove-asked', needs: 'packs-remove-asked', homes: ['library'] },
  { state: 'packs-remove-asked-held', needs: 'packs-remove-asked-held', homes: ['library'] },
  { state: 'packs-held-folded', needs: 'packs-held', homes: ['library'] },
  { state: 'packs-finishing', needs: 'packs-finishing', homes: ['library'] },
  // Round 8 items 6 and 7: a long search that empties a drawer (its line wraps), and a sound playing (its row's square).
  { state: 'library-no-match', needs: 'library-no-match', homes: ['library'] },
  { state: 'library-sfx-playing', needs: 'library-sfx-playing', homes: ['library'] },
  // The Props drawer with Place props on spoken words in it (UI round 1, builds 4 and 5): over the pictures in their groups, on a
  // new install (the pack list under them), with a dozen placed, the same over the Trimmer dock, while another maker builds (its
  // line), and in a copy of the app that lost its props (the line that says so over it, the pack list under it).
  { state: 'library-props', needs: 'library-props', homes: ['library'] },
  { state: 'library-props-fresh', needs: 'library-props-fresh', homes: ['library'] },
  { state: 'library-props-placed', needs: 'library-props-placed', homes: ['library'] },
  { state: 'dock-library-props', needs: 'library-props-dock', dock: true, homes: ['library'] },
  { state: 'library-props-waits', needs: 'library-props-waits', homes: ['library'] },
  { state: 'library-empty-props', needs: 'library-empty-props', homes: ['library'] },
  // Narration's "My words, my photos": each face of its page, and the rows over a clip's dock.
  ...['empty', 'lines', 'open', 'look', 'long', 'gone', 'cutting', 'match', 'matching', 'matched', 'no-finder', 'no-helper', 'building', 'built', 'built-open', 'changed', 'away', 'waits',
    // Its Timing fold, folded out.
    'timing', 'song', 'song-short', 'song-once', 'no-song', 'song-muted', 'song-reading', 'song-unread', 'no-beat', 'song-no-helper', 'voice', 'no-voice', 'voice-unsaid', 'voice-unheard', 'voice-no-model', 'voice-no-helper', 'voice-listening', 'song-gone', 'song-unnamed', 'voice-unnamed', 'voice-wordless', 'voice-turned', 'said', 'together',
    // Videos beside the photos, and the part of one that is shown.
    'films', 'film-open', 'film-short', 'film-finder', 'film-getting'].map((face) => ({ state: `narration-${face}`, needs: `narration-${face}`, homes: ['narration'] })),
  // And its "My video", from the empty page to a talk with its posters built.
  ...['no-video', 'pick', 'several', 'missing', 'no-sound', 'no-helper', 'starting', 'no-model', 'unheard', 'unheard-off', 'upright', 'hearing', 'wordless', 'lines', 'lines-off', 'lines-finder', 'lines-getting', 'lines-nobody', 'pauses', 'pause', 'pauses-loud', 'pauses-waiting', 'pauses-cut', 'finding', 'looking', 'look', 'poster', 'label', 'nothing', 'names', 'long', 'building', 'built', 'problem', 'waits'].map((face) => ({ state: `talk-${face}`, needs: `talk-${face}`, homes: ['narration'] })),
  { state: 'dock-narration', needs: 'narration-dock', dock: true, homes: ['narration'] },
  { state: 'dock-director', needs: 'video-clip', dock: true, homes: ['director'] },
  // The card tiles (UI round 1) over the dock, which is how they stand once a card has been added: the button, then what is left for the cards' own scroller.
  { state: 'dock-text', needs: 'video-clip', dock: true, homes: ['text'] },
  { state: 'dock-colour-cards', needs: 'video-clip', dock: true, homes: ['colourcards'] },
  { state: 'dock-newspaper', needs: 'video-clip', dock: true, homes: ['newspaper'] },
  { state: 'dock-grade', needs: 'video-clip', dock: true, homes: ['grade'] },
  // Card ring keeps its source line over its button, so its panel is one block the Shelf's own box scrolls.
  { state: 'dock-card-ring', needs: 'video-clip', dock: true, homes: ['cardring'] },
  // The Looks tile where main could write no look's file: one card, and the line that says why.
  { state: 'looks-missing', needs: 'looks-missing', homes: ['grade'] },
  // A mixed colour card selected (UI round 1, build 2): its block, six rows with the five directions on one, scrolled into view under the tile it came from.
  { state: 'dock-colour-mixed', needs: 'colour-clip-mixed', dock: true, homes: ['colourcards'] },
  // The same card as a glow: three sliders more, a colour card's block at its tallest.
  { state: 'dock-colour-round', needs: 'colour-clip-round', dock: true, homes: ['colourcards'] },
  // A text card of 201 words: the box of their chips, two rows of them in view, under the words' own box.
  { state: 'dock-text-words', needs: 'text-long', dock: true, homes: ['text'] },
  // A clip's shadow and its glow, each with its sliders open under Rotate.
  { state: 'dock-shadow', needs: 'photo-shadow', dock: true, homes: ['shelf'] },
  { state: 'dock-glow', needs: 'photo-glow', dock: true, homes: ['shelf'] },
  { state: 'dock-printing', needs: 'photo-printing', dock: true, homes: ['shelf'] },
  { state: 'dock-print-finder', needs: 'photo-print-finder', dock: true, homes: ['shelf'] },
  // Follow the subject's analysis running: the busy button and its X on one row in the dock (Round 7 item 13).
  { state: 'dock-reframe-finding', needs: 'reframe-finding', dock: true, homes: ['shelf'] },
  // A ramped clip: the speed panel's line that it plays without its own sound (POLISH.md Round 4 item 10).
  { state: 'dock-ramped', needs: 'video-ramped', dock: true, homes: ['shelf'] },
  // Several clips selected: the dock's line naming the one clip its controls change (POLISH.md Round 4 item 12).
  { state: 'dock-several', needs: 'two-clips-selected', dock: true, homes: ['shelf'] },
  // Direct's result with the no-beats note on its own line (docs/BETA.md R1), and with the copy rules' three notes open (R3).
  { state: 'director-no-beats', needs: 'director-no-beats', homes: ['director'] },
  // The same with the song never read: the AI helper installed but failing, and not installed (the whole-group review).
  { state: 'director-beats-unread', needs: 'director-beats-unread', homes: ['director'] },
  { state: 'director-beats-need-helper', needs: 'director-beats-need-helper', homes: ['director'] },
  { state: 'director-copy-notes', needs: 'director-copy-notes', homes: ['director'] },
  // Direct running: its stage on the button and the Stop beside it (fine-tuning Round 7 item 11).
  { state: 'director-running', needs: 'director-asking-more-room', homes: ['director'] },
  // The Director's pictures, each with its "Leave out" switch, and with one left out ("Put back", the header's "3 of 4") (R2 item 3).
  { state: 'director-pool', needs: 'photo-clip', homes: ['director'] },
  { state: 'director-left-out', needs: 'director-left-out', homes: ['director'] },
  // Every picture left out: the line saying why Direct is greyed out (R2 item 3).
  { state: 'director-all-left-out', needs: 'director-all-left-out', homes: ['director'] },
  // The URL tile with a link: its rows, and each fold-down list unfolded.
  { state: 'url-link', needs: 'link-transcript', homes: ['url'] },
  { state: 'url-qualities', needs: 'link-qualities', homes: ['url'] },
  { state: 'url-formats', needs: 'link-formats', homes: ['url'] },
  { state: 'url-lengths', needs: 'link-best-lengths', homes: ['url'] },
  // Best clips' row since the clip maker's lane 2: the count list, its Custom box (holding a count, and refusing one), the size list.
  { state: 'url-counts', needs: 'link-best-counts', homes: ['url'] },
  { state: 'url-count-custom', needs: 'link-best-count-custom', homes: ['url'] },
  { state: 'url-count-refused', needs: 'link-best-count-refused', homes: ['url'] },
  // "How many · 10" with its Custom box: the widest chip, the row's tightest case (the whole-lane review).
  { state: 'url-count-custom-wide', needs: 'link-best-count-custom-wide', homes: ['url'] },
  { state: 'url-sizes', needs: 'link-best-sizes', homes: ['url'] },
  // The captions chip (the clip maker's lane 3, piece 3): its list unfolded, and Custom's Font, Size and Place on the list's line.
  { state: 'url-captions', needs: 'link-best-captions', homes: ['url'] },
  { state: 'url-captions-custom', needs: 'link-best-captions-custom', homes: ['url'] },
  // The whole-lane review: the folded chip at its longest text ("Captions · Smart 2"), and Custom open while Analyse runs.
  { state: 'url-captions-smart2', needs: 'link-best-captions-smart2', homes: ['url'] },
  { state: 'url-captions-running', needs: 'link-best-captions-custom-running', homes: ['url'] },
  // The music chip (the clip maker's lane 4, piece 1): folded Off, its list with nothing chosen, a song chosen folded at
  // the chip's longest reading and unfolded, the refusal line, and the list open while Analyse runs (the row's most lines).
  { state: 'url-music-off', needs: 'link-best-music-off', homes: ['url'] },
  { state: 'url-music', needs: 'link-best-music', homes: ['url'] },
  { state: 'url-music-song', needs: 'link-best-music-song', homes: ['url'] },
  { state: 'url-music-song-open', needs: 'link-best-music-song-open', homes: ['url'] },
  { state: 'url-music-refused', needs: 'link-best-music-refused', homes: ['url'] },
  { state: 'url-music-running', needs: 'link-best-music-running', homes: ['url'] },
  // The transitions chip (lane 4, piece 2): greyed on a link (every link state shows it; this one names it), and for the
  // owner's own video its list unfolded, the chip On folded, and its list open with a song chosen while Analyse runs.
  { state: 'url-transitions-link', needs: 'link-transcript', homes: ['url'] },
  { state: 'url-transitions', needs: 'file-best-transitions', homes: ['url'] },
  { state: 'url-transitions-on', needs: 'file-best-transitions-on', homes: ['url'] },
  { state: 'url-transitions-running', needs: 'file-best-transitions-running', homes: ['url'] },
  { state: 'url-range', needs: 'ingest-range', homes: ['url'] },
  // Your own video as the source (the clip maker's lane 2, piece 2): the tile with the file and each of Whisper's lines.
  { state: 'url-file', needs: 'file-source', homes: ['url'] },
  { state: 'url-file-ready', needs: 'file-ready', homes: ['url'] },
  { state: 'url-file-no-model', needs: 'file-no-model', homes: ['url'] },
  { state: 'url-file-starting', needs: 'file-starting', homes: ['url'] },
  { state: 'url-file-transcribing', needs: 'file-transcribing', homes: ['url'] },
  { state: 'url-file-failed', needs: 'file-failed', homes: ['url'] },
  // A link's Whisper press still running after Choose: its line and Stop under the file's row (the whole-lane review).
  { state: 'url-file-listen-elsewhere', needs: 'file-listen-elsewhere', homes: ['url'] },
  // "Transcribe with Whisper" for a link (the clip maker's lane 2, piece 3): each of its lines under the row, and the button pressable on a link with no captions.
  { state: 'url-whisper-link-ready', needs: 'link-no-captions-helper', homes: ['url'] },
  { state: 'url-listen-reading', needs: 'link-listen-reading', homes: ['url'] },
  // Get transcript's reading line with its X, and the longer line while yt-dlp is got first; Whisper's first stage the same (Round 6 item 8).
  { state: 'url-reading', needs: 'link-reading', homes: ['url'] },
  { state: 'url-reading-tool', needs: 'link-reading-tool', homes: ['url'] },
  { state: 'url-listen-reading-tool', needs: 'link-listen-reading-tool', homes: ['url'] },
  { state: 'url-listen-sound', needs: 'link-listen-sound', homes: ['url'] },
  { state: 'url-listen-words', needs: 'link-listen-words', homes: ['url'] },
  { state: 'url-listen-failed', needs: 'link-listen-failed', homes: ['url'] },
  // The link's words could not be fetched: the failure in plain words where main's raw text stood (R2 item 5).
  { state: 'url-link-failed', needs: 'link-failed', homes: ['url'] },
  { state: 'url-listen-elsewhere', needs: 'link-listen-elsewhere', homes: ['url'] },
  // The panel beside the picture: the cards, the link's words, the selected clip's words with Find graphics' results.
  { state: 'panel-clips', needs: 'link-best-clips', foldout: 'clips', homes: ['url', 'foldclips'] },
  // The longest model note under the cards (MODEL_NO_ROOM_NOTE, 105 characters against the no-model note's 52 in panel-clips): more lines under the cards.
  { state: 'panel-clips-no-room', needs: 'link-best-clips-no-room', foldout: 'clips', homes: ['url', 'foldclips'] },
  // The running line with its Stop, here and for another video, and the stopped note under the cards (Round 6 item 10).
  { state: 'panel-clips-running', needs: 'link-best-clips-running', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-clips-elsewhere', needs: 'link-best-clips-elsewhere', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-clips-stopped', needs: 'link-best-clips-stopped', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-link-words', needs: 'link-run', foldout: 'transcript', words: 'link', homes: ['url', 'foldtranscript'] },
  // A clip is selected in these two, so the Trimmer dock is on screen too: panel-both-words is the full URL tile beside the dock.
  { state: 'panel-clip-words', needs: 'transcript-graphics-asr', dock: true, foldout: 'transcript', words: 'clip', homes: ['transcript', 'foldtranscript'] },
  { state: 'panel-both-words', needs: 'foldout-both-words', dock: true, foldout: 'transcript', homes: ['url', 'foldtranscript'] },
  // The long things of each journey (the whole-lane review, 2026-11-27): a card's question and its steps, the
  // link's words after Clip download, the short blocks the URL tile keeps (no captions, the language choice),
  // Edit's words and Find graphics' dropped list in the clip's transcript.
  { state: 'panel-card-question', needs: 'link-best-clips-question', foldout: 'clips', homes: ['url', 'foldclips'] },
  // The question in a size's words (lane 2): 1:1 chosen, the project saved, so its longest line is on the card.
  { state: 'panel-card-question-square', needs: 'link-best-clips-question-square', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-card-steps', needs: 'link-best-clips-clipped', foldout: 'clips', homes: ['url', 'foldclips'] },
  // Three cards' captions steps in the choice's words (lane 3, piece 3), and the three longest of them (kept off the faces).
  { state: 'panel-card-steps-looks', needs: 'link-best-clips-clipped-looks', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-card-steps-looks-smart', needs: 'link-best-clips-clipped-looks-smart', foldout: 'clips', homes: ['url', 'foldclips'] },
  // Three cards' music steps (lane 4, piece 1): laid, laid again, left as changed; and the project's own music, no room, unreadable.
  { state: 'panel-card-steps-music', needs: 'link-best-clips-clipped-music', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-card-steps-music-skips', needs: 'link-best-clips-clipped-music-skips', foldout: 'clips', homes: ['url', 'foldclips'] },
  // The sync's lines (lane 4, piece 3): slid onto the blends with the farthest said, every blend on a beat, no helper; and the beats unread, beside a card whose song's beat is being read.
  { state: 'panel-card-steps-music-beat', needs: 'link-best-clips-clipped-music-beat', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-card-steps-music-beat-unread', needs: 'link-best-clips-clipped-music-beat-unread', foldout: 'clips', homes: ['url', 'foldclips'] },
  // Cards' transitions steps (lane 4, piece 2): blended, the first, a link's; no footage, not Clip it's, a gap; already, no picture.
  { state: 'panel-card-steps-transitions', needs: 'link-best-clips-clipped-transitions', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-card-steps-transitions-skips', needs: 'link-best-clips-clipped-transitions-skips', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-card-steps-transitions-more', needs: 'link-best-clips-clipped-transitions-more', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-link-clipped', needs: 'link-clipped', foldout: 'transcript', words: 'link', homes: ['url', 'foldtranscript'] },
  // A Clip download that failed (Round 6, item 6): its line, the longest plain reason and Clip download, back, under the rows.
  { state: 'panel-link-clip-failed', needs: 'link-clip-failed', foldout: 'transcript', words: 'link', homes: ['url', 'foldtranscript'] },
  // Your own video's words beside the picture (a run picked; after Clip it; with a clip of it selected and the switch), its cards and a card's steps.
  { state: 'panel-file-words', needs: 'file-run', foldout: 'transcript', words: 'link', homes: ['url', 'foldtranscript'] },
  { state: 'panel-file-clipped', needs: 'file-clipped', foldout: 'transcript', words: 'link', homes: ['url', 'foldtranscript'] },
  { state: 'panel-file-both-words', needs: 'file-both-words', dock: true, foldout: 'transcript', words: 'link', homes: ['url', 'foldtranscript'] },
  { state: 'panel-file-clips', needs: 'file-best-clips', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-file-card-steps', needs: 'file-best-clips-clipped', foldout: 'clips', homes: ['url', 'foldclips'] },
  // The whole-lane review's faces of a file: the Transcript tab and the Clips tab before its words, and a file card's question.
  { state: 'panel-file-empty', needs: 'file-source', foldout: 'transcript', homes: ['url', 'foldtranscript'] },
  { state: 'panel-file-clips-no-words', needs: 'file-source', foldout: 'clips', homes: ['url', 'foldclips'] },
  { state: 'panel-file-card-question', needs: 'file-best-clips-question', foldout: 'clips', homes: ['url', 'foldclips'] },
  // A link's words the speech model made, a run picked: the same rows and Clip download as captions' words.
  { state: 'panel-heard-words', needs: 'link-heard-run', foldout: 'transcript', words: 'link', homes: ['url', 'foldtranscript'] },
  { state: 'url-no-captions', needs: 'link-no-captions', homes: ['url'] },
  { state: 'url-no-language', needs: 'link-no-language', homes: ['url'] },
  { state: 'panel-clip-editing', needs: 'transcript-editing', dock: true, foldout: 'transcript', words: 'clip', homes: ['transcript', 'foldtranscript'] },
  { state: 'panel-clip-drops', needs: 'transcript-graphics-drops', dock: true, foldout: 'transcript', words: 'clip', homes: ['transcript', 'foldtranscript'] },
  // The user's own complaint ("when i click on the current clip … its own custom setting is overlapping … find
  // graphics"): a graphic selected, its settings in the dock, the Transcript tile open and the panel on its words.
  { state: 'dock-graphic', needs: 'graphic-lower-third', dock: true, foldout: 'transcript', words: 'clip', homes: ['transcript', 'foldtranscript'] },
  // The left column dragged to its 45 % limit: the right column at its narrowest (the transport row, the canvas bar).
  { state: 'wide-left-url', needs: 'link-transcript', left: 'widest', homes: ['url'] },
  { state: 'wide-left-dock', needs: 'video-clip', dock: true, left: 'widest', homes: ['transcript'] },
  // The Text tile's cards at that width: their columns fill it, so it holds the most to a row.
  { state: 'wide-left-text', needs: 'none', left: 'widest', homes: ['text'] },
  // The strips at the foot of the left column.
  { state: 'output-open', needs: 'none', homes: ['output'] },
  // The caption block's Looks row (the clip maker's lane 3, piece 2): One look is output-open's; Smart 2 with its line,
  // the longest of its four lines (a Hindi or Telugu track with a text style), and captions off with the row greyed.
  { state: 'output-looks', needs: 'captions-looks-two', homes: ['output'] },
  { state: 'output-looks-longest', needs: 'captions-looks-indic-text-style', homes: ['output'] },
  { state: 'output-captions-off', needs: 'captions-flipped', homes: ['output'] },
  { state: 'output-looks-off', needs: 'captions-looks-off', homes: ['output'] },
  // The caption note with its sentence for a face libass cannot find (the Clean preset, docs/CLIPS.md §16.131).
  { state: 'output-captions-face', needs: 'captions-drawn-face', homes: ['output'] },
  { state: 'export-open', needs: 'none', homes: ['export'] },
  // The Exports list's Preparing row (Round 2, item 9): the file's name, its X, the bar and 'drawing the cards · 3 of 12'.
  { state: 'export-preparing', needs: 'export-preparing', homes: ['export'] },
  // Help > Report a Problem…'s card (ReportProblem.tsx), read on its own: as it opens over an empty log, with a
  // message and the log shown (cut, with its note), and after a failed Send (the error line, Copy still there).
  { state: 'report-card', needs: 'report-open', homes: [], card: '[data-report-card]' },
  { state: 'report-card-log', needs: 'report-filled', homes: [], card: '[data-report-card]' },
  { state: 'report-card-failed', needs: 'report-failed', homes: [], card: '[data-report-card]' },
  // Its tallest face at once (the critics' review): 200 long lines cut, the longest message and email, a failed Send, then Copied.
  { state: 'report-card-tallest', needs: 'report-tallest', homes: [], card: '[data-report-card]' },
  // The update notice (UpdateBar.tsx): the bar alone, and under the recovery bar, both clear of the Mac's window buttons;
  // and its row on Settings > Security, updates, logs, with a newer version and Download, and after a failed check.
  { state: 'update-bar', needs: 'update-offered', homes: [], bars: ['update'] },
  { state: 'update-and-recovery-bars', needs: 'update-and-recovery-offered', homes: [], bars: ['recovery', 'update'] },
  { state: 'settings-updates-newer', needs: 'settings-updates-newer', homes: [], card: '[data-settings-card]' },
  { state: 'settings-updates-failed', needs: 'settings-updates-failed', homes: [], card: '[data-settings-card]' },
  // Round 8, item 20: Check now reads Checking… while the check runs.
  { state: 'settings-updates-checking', needs: 'settings-updates-checking', homes: [], card: '[data-settings-card]' },
  // The settings window (SettingsWindow.tsx), read on its own: its six cards with the contact card under them (and that
  // one's tallest, when a copy was refused), then each page as it first opens. AI models has its four choices in one row,
  // and below it as many rows as the choice has.
  { state: 'settings-cards', needs: 'settings-cards', homes: [], card: '[data-settings-card]' },
  { state: 'settings-contact-failed', needs: 'settings-contact-failed', homes: [], card: '[data-settings-card]' },
  { state: 'settings-ai', needs: 'settings-ai', homes: [], card: '[data-settings-card]' },
  { state: 'settings-voice', needs: 'settings-voice', homes: [], card: '[data-settings-card]' },
  { state: 'settings-helper', needs: 'settings-helper', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram', needs: 'settings-telegram', homes: [], card: '[data-settings-card]' },
  // Its other faces: an installed app's, a key that is none, the digits with a wrong number in, connected, that at its
  // longest, with no AI and its press, Disconnect's question, and a file that would not go.
  { state: 'settings-telegram-closed', needs: 'settings-telegram-closed', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram-refused', needs: 'settings-telegram-not-a-key', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram-digits', needs: 'settings-telegram-digits-wrong', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram-on', needs: 'settings-telegram-on', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram-longest', needs: 'settings-telegram-longest', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram-no-ai', needs: 'settings-telegram-no-ai', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram-disconnect', needs: 'settings-telegram-disconnect', homes: [], card: '[data-settings-card]' },
  { state: 'settings-telegram-left-behind', needs: 'settings-telegram-left-behind', homes: [], card: '[data-settings-card]' },
  { state: 'settings-security', needs: 'settings-security', homes: [], card: '[data-settings-card]' },
  { state: 'settings-files-asked', needs: 'settings-files-asked', homes: [], card: '[data-settings-card]' },
  { state: 'settings-files-cleared', needs: 'settings-files-cleared', homes: [], card: '[data-settings-card]' },
  { state: 'settings-about', needs: 'settings-about', homes: [], card: '[data-settings-card]' },
  // Its two folds opened.
  { state: 'settings-security-privacy', needs: 'settings-security-privacy', homes: [], card: '[data-settings-card]' },
  { state: 'settings-about-licences', needs: 'settings-about-licences', homes: [], card: '[data-settings-card]' },
  // Its fullest pages: a saved key kept for another address, the speech models with one downloading, and the helper short
  // of a feature (three presses, the runtime's sentence and link) with Remove's question open.
  { state: 'settings-ai-key-elsewhere', needs: 'director-key-elsewhere', homes: [], card: '[data-settings-card]' },
  { state: 'settings-ai-kept', needs: 'ai-auto-kept', homes: [], card: '[data-settings-card]' },
  { state: 'settings-ai-hosted-new', needs: 'ai-hosted-new', homes: [], card: '[data-settings-card]' },
  { state: 'settings-ai-key-replaces', needs: 'ai-key-replaces', homes: [], card: '[data-settings-card]' },
  { state: 'settings-ai-cloud', needs: 'ai-ollama-cloud', homes: [], card: '[data-settings-card]' },
  { state: 'settings-security-elsewhere', needs: 'security-ai-elsewhere', homes: [], card: '[data-settings-card]' },
  { state: 'settings-helper-parts', needs: 'settings-helper-parts', homes: [], card: '[data-settings-card]' },
  { state: 'settings-voice-busy', needs: 'speech-model-busy', homes: [], card: '[data-settings-card]' },
  { state: 'settings-helper-short', needs: 'helper-short', homes: [], card: '[data-settings-card]' },
  { state: 'settings-helper-remove', needs: 'helper-remove-asked', homes: [], card: '[data-settings-card]' },
  // The Notepad's panel (Notepad.tsx), read on its own: each section with much in it, a reminder being changed, a question asked
  // in a row's place, a line over the boxes. And a reminder's pop-up (ReminderCard.tsx), one, and more than the window is tall.
  { state: 'notepad-reminders', needs: 'notepad-reminders-full', homes: [], card: '[data-notepad]' },
  { state: 'notepad-reminder-changing', needs: 'notepad-reminder-changing', homes: [], card: '[data-notepad]' },
  { state: 'notepad-reminder-delete', needs: 'notepad-reminder-delete', homes: [], card: '[data-notepad]' },
  { state: 'notepad-calendar', needs: 'notepad-calendar', homes: [], card: '[data-notepad]' },
  { state: 'notepad-notes', needs: 'notepad-notes-full', homes: [], card: '[data-notepad]' },
  { state: 'notepad-note', needs: 'notepad-note', homes: [], card: '[data-notepad]' },
  { state: 'notepad-note-delete', needs: 'notepad-note-delete', homes: [], card: '[data-notepad]' },
  { state: 'notepad-unread', needs: 'notepad-unread', homes: [], card: '[data-notepad]' },
  { state: 'reminder', needs: 'reminder-due', homes: [], card: '[data-reminder]' },
  { state: 'reminder-many', needs: 'reminder-many', homes: [], card: '[data-reminder]' },
  // The first-run setup card (SetupScreen.tsx), read on its own as the Report card is: as it first opens with nothing
  // installed, the helper ready (three speech lines, the subject finder's press), a machine the
  // helper is not built for, the library downloading (its bar), the subject finder downloading (its words and X), and
  // its tallest face (every long line at once), where the body must scroll and the header and foot stay in view.
  { state: 'setup-card', needs: 'setup-first-open', homes: [], card: '[data-setup-card]' },
  { state: 'setup-card-ready', needs: 'setup-helper-ready', homes: [], card: '[data-setup-card]' },
  { state: 'setup-card-unsupported', needs: 'setup-helper-unsupported', homes: [], card: '[data-setup-card]' },
  { state: 'setup-card-pack-installing', needs: 'setup-pack-installing', homes: [], card: '[data-setup-card]' },
  { state: 'setup-card-subject-fetching', needs: 'setup-subject-fetching', homes: [], card: '[data-setup-card]' },
  // A failed press: the card's failure line above the foot (a toast would be under the scrim).
  { state: 'setup-card-failed', needs: 'setup-subject-failed', homes: [], card: '[data-setup-card]' },
  { state: 'setup-card-tallest', needs: 'setup-tallest', homes: [], card: '[data-setup-card]' }
]

/**
 * What overlaps on purpose. Each entry is a selector and its reason; an
 * overlap PAIR one of whose controls matches it (or sits inside a match) is
 * not reported. Nothing else is excused: a control named here is still
 * reported covered, cut off or sideways. Empty until a run on the page shows
 * a deliberate overlap (the head comment says why the badge and the handles
 * are not one); tests/renderer/overlapCheckWiring.test.ts holds every entry
 * to a reason and to a selector some component still draws.
 */
export const BY_DESIGN: readonly { selector: string; why: string }[] = []

/**
 * What runs past its own box on purpose, into room kept for it. Each entry
 * excuses that ELEMENT's sideways finding and nothing else: the boxes around
 * it are still read, so an overhang with no room kept for it is found on
 * them. The same test holds these to a reason and to a selector still drawn.
 */
export const OVERHANG_BY_DESIGN: readonly { selector: string; why: string }[] = [
  {
    selector: '[data-wave-box]',
    why: 'The Trimmer\'s end handle is centred on the last point of the waveform, so half of it (6 px) hangs past the waveform box, into the 6 px gutter the box keeps on each side (Waveform.tsx mx-1.5). Before the gutter the same 6 px ran past the dock, which is still read.'
  },
  {
    selector: '[data-music-box]',
    why: 'The same two handles on Beat sync\'s song (MusicRange.tsx): half of the end one, 6 px, hangs into the gutter the box keeps on each side. Found 2026-12-29, the first time a state with a song in this tile was read.'
  },
  {
    selector: '[data-busy-badge]',
    why: 'A tile\'s busy badge is a box the size of its spinner (9 px in the folded strip), and the spinner turns in place: a square glyph at an angle reads up to 12.7 px wide, so the badge read 11 px of content in 9 at whatever angle the reading fell on (found 2026-12-24 in library-props-waits, the same badge clean in build-waits at another angle). The drawn arc is a circle and never leaves the dot, and the corners turn over the tile\'s own face.'
  }
]

/** Things that can be pressed or typed in, by tag or by role. A tabindex of -1 is focusable by script only, and left out. */
export const CONTROL = [
  'button',
  'input',
  'select',
  'textarea',
  'a[href]',
  'summary',
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="slider"]',
  '[tabindex]:not([tabindex="-1"])'
].join(', ')

export interface Named {
  tag: string
  text: string
  data: Record<string, string>
  box: { x: number; y: number; w: number; h: number }
  /** The data- attributes of the nearest element around it that has any: where to look for an icon-only button or a plain div. */
  within: Record<string, string> | null
}

export interface OverlapStateResult {
  state: string
  overlaps: { how: 'overlap' | 'inside'; a: Named; b: Named; shared: Named['box'] }[]
  covered: { control: Named; by: Named }[]
  cutOff: { control: Named; clip: Named; past: Partial<Record<'left' | 'right' | 'top' | 'bottom', number>> }[]
  sideways: { element: Named; scrollWidth: number; clientWidth: number }[]
}

export interface OverlapResult {
  ok: boolean
  width: number
  height: number
  states: OverlapStateResult[]
  skipped: { state: string; why: string }[]
  summary: string
  ms: number
}

export interface OverlapOptions {
  /** Only these states, by name (OVERLAP_STATES). */
  states?: readonly string[]
  /** Leave the last state on screen. */
  keep?: boolean
  /** Read the made-up faults instead of any state (see the head comment); returns a PlantResult. */
  plant?: boolean
}

const round = (n: number): number => Math.round(n * 10) / 10
const cut = (text: string): string => (text.length > 40 ? `${text.slice(0, 39)}…` : text)

const dataOf = (el: Element): Record<string, string> => {
  const data: Record<string, string> = {}
  for (const a of el.attributes) if (a.name.startsWith('data-')) data[a.name] = a.value
  return data
}

/** An element as a person could find it: its tag, its words or title, its data- attributes, its box, and what it is inside. */
export function nameOf(el: Element): Named {
  const r = el.getBoundingClientRect()
  const said = (el.textContent ?? '').replace(/\s+/g, ' ').trim() || el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('placeholder') || ''
  let within: Record<string, string> | null = null
  for (let at = el.parentElement; at && !within; at = at.parentElement) {
    const data = dataOf(at)
    if (Object.keys(data).length > 0) within = data
  }
  return { tag: el.tagName.toLowerCase(), text: cut(said), data: dataOf(el), box: { x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) }, within }
}

const fromBox = (b: Box): Named['box'] => ({ x: round(b.left), y: round(b.top), w: round(b.right - b.left), h: round(b.bottom - b.top) })

const byDesign = (el: Element): boolean => BY_DESIGN.some(({ selector }) => el.matches(selector) || el.closest(selector) !== null)

/**
 * Inside something drawn over the whole window (a picker): position fixed on
 * it or above it — up to `within`, when the region read is itself such a
 * card (OverlapState.card): then only a fixed layer INSIDE the card counts.
 */
function inFixed(el: Element, within: Element | null = null): boolean {
  for (let at: Element | null = el; at && at !== document.body && at !== within; at = at.parentElement) {
    if (getComputedStyle(at).position === 'fixed') return true
  }
  return false
}

const clips = (value: string): boolean => value === 'hidden' || value === 'clip'
const scrolls = (value: string): boolean => value === 'auto' || value === 'scroll'

/** The part of an element's box a person can see: cut by the window and by every box around it that clips or scrolls. */
function seenBox(el: Element, view: Box): Box | null {
  let box: Box | null = intersect(boxFrom(el.getBoundingClientRect()), view)
  for (let at = el.parentElement; at && box; at = at.parentElement) {
    const style = getComputedStyle(at)
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
    box = intersect(box, boxFrom(at.getBoundingClientRect()))
  }
  return box
}

/** The nearest ancestor that clips `el` on an axis without scrolling there, or null (one scrolls first, or none clips). */
export function clipper(el: Element, axis: 'x' | 'y'): Element | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const style = getComputedStyle(at)
    const value = axis === 'x' ? style.overflowX : style.overflowY
    if (scrolls(value)) return null
    if (clips(value)) return at
  }
  return null
}

function visible(el: Element): boolean {
  if (el.getClientRects().length === 0) return false
  const check = (el as Element & { checkVisibility?: (o?: { visibilityProperty?: boolean }) => boolean }).checkVisibility
  return check ? check.call(el, { visibilityProperty: true }) : true
}

/** How far `el` runs past its nearest clipper, on each axis that clipper does not scroll; null when it does not. */
function cutOffOf(el: Element): OverlapStateResult['cutOff'] {
  const out: OverlapStateResult['cutOff'] = []
  const own = boxFrom(el.getBoundingClientRect())
  for (const axis of ['x', 'y'] as const) {
    const at = clipper(el, axis)
    if (!at) continue
    const all = pastEdges(own, boxFrom(at.getBoundingClientRect()))
    const past = axis === 'x' ? { left: all.left, right: all.right } : { top: all.top, bottom: all.bottom }
    const kept = Object.fromEntries(Object.entries(past).filter(([, v]) => v !== undefined))
    if (Object.keys(kept).length > 0) out.push({ control: nameOf(el), clip: nameOf(at), past: kept })
  }
  return out
}

const sized = (el: Element): boolean => {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/**
 * One state read off the page. `regions` defaults to the window's own
 * (census.ts `windowRegions`); the planted run passes the ones it found
 * before it planted, since the plant is one more child than the finders allow.
 */
export function readPage(
  state: string,
  regions: Record<string, Element[]> = windowRegions(),
  card: Element | null = null,
  keepClear: Box | null = null
): OverlapStateResult {
  const view: Box = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
  const roots = Object.values(regions).flat()
  const seen = new Set<Element>()
  /** Every control on screen: drawn, not in a picker, with a size. */
  const all: Element[] = []
  /** Those with some part a person can see, and that part. */
  const controls: { el: Element; box: Box }[] = []
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll(CONTROL)]) {
      if (seen.has(el) || !el.matches(CONTROL)) continue
      seen.add(el)
      if (!visible(el) || inFixed(el, card) || !sized(el)) continue
      all.push(el)
      if (!measurable(boxFrom(el.getBoundingClientRect()), view)) continue
      const box = seenBox(el, view)
      if (box && measurable(box, view)) controls.push({ el, box })
    }
  }

  const overlaps = collisions(controls, (a, b) => a.el.contains(b.el) || b.el.contains(a.el))
    .filter(({ a, b }) => !byDesign(a.el) && !byDesign(b.el))
    .map(({ a, b, how, shared }) => ({
      how,
      a: nameOf(a.el),
      b: nameOf(b.el),
      shared: fromBox(shared)
    }))

  const covered: OverlapStateResult['covered'] = []
  for (const { el, box } of controls) {
    /*
     * The one-pixel rule (overlapGeometry.ts), for what can be seen of a
     * control: its centre must be MORE than a pixel from each of its edges to
     * be its own, so two pixels or less of it, either way, is not asked —
     * the point lies within the slack of an edge, and whatever is next may
     * answer. All found by the first runs on the page (2026-11-27), none of
     * them a fault: a row scrolled until a sliver of it shows at the foot of
     * its list (a dock slider with 1.3 px showing, a transcript row's time, at
     * 1100×680); a checkbox kept for the keyboard at 1 px beside its drawn box
     * (the transport's Loop and Scrub, pressed through their label); a panel
     * divider, a line 1 px thick that react-resizable-panels takes the pointer
     * for by its own region.
     */
    if (widthOf(box) <= 2 * OVERLAP_SLACK_PX || heightOf(box) <= 2 * OVERLAP_SLACK_PX) continue
    const x = (box.left + box.right) / 2
    const y = (box.top + box.bottom) / 2
    const hit = document.elementFromPoint(x, y)
    if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue
    covered.push({ control: nameOf(el), by: nameOf(hit) })
  }

  /*
   * Cut off: every control, seen or not (one wholly past a clipper that does
   * not scroll is the worst case, and has no part to see), and every scroll
   * box in the regions — a scroll box grown past the Panel that clips it hides
   * its foot for good, while each control in it is "inside a box that scrolls".
   */
  const cutOff: OverlapStateResult['cutOff'] = []
  for (const el of all) cutOff.push(...cutOffOf(el))
  const scrollBoxes = new Set<Element>()
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (scrollBoxes.has(el) || seen.has(el)) continue
      const style = getComputedStyle(el)
      if (!scrolls(style.overflowX) && !scrolls(style.overflowY)) continue
      scrollBoxes.add(el)
      if (!visible(el) || inFixed(el, card) || !sized(el)) continue
      cutOff.push(...cutOffOf(el))
    }
  }

  const side: OverlapStateResult['sideways'] = []
  for (const root of [...(regions.left ?? []), ...(regions.panel ?? []), ...(regions.card ?? [])]) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!(el instanceof HTMLElement) || !visible(el)) continue
      // A text cut with an ellipsis is cut on purpose (a chapter chip's long title); its own box says so.
      if (getComputedStyle(el).textOverflow === 'ellipsis') continue
      // A box for typing scrolls its own text: a long link in the link box is not the layout running over.
      if (el.matches('input, textarea')) continue
      if (!sideways(el.scrollWidth, el.clientWidth)) continue
      // Only the element named is excused: what holds it is still read, so an overhang that reaches further is found there.
      if (OVERHANG_BY_DESIGN.some(({ selector }) => el.matches(selector))) continue
      side.push({ element: nameOf(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth })
    }
  }

  if (keepClear) overlaps.push(...underKeepClear(roots, keepClear, card))

  return { state, overlaps, covered, cutOff, sideways: side }
}

/** What stands for the Mac's window buttons in a finding: not an element of the page, so it has a made-up tag. */
export const WINDOW_BUTTONS_NAMED = 'window-buttons'

/**
 * Everything a person reads or presses (a control, or an element with words
 * of its own) whose box takes more than a pixel each way of `keep`: the
 * corner where a Mac draws the window's buttons over the page. Each is an
 * overlap with "the window buttons".
 */
export function underKeepClear(roots: readonly Element[], keep: Box, card: Element | null = null): OverlapStateResult['overlaps'] {
  const buttons: Named = { tag: WINDOW_BUTTONS_NAMED, text: 'the window buttons', data: {}, box: fromBox(keep), within: null }
  const out: OverlapStateResult['overlaps'] = []
  const seen = new Set<Element>()
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (seen.has(el)) continue
      seen.add(el)
      const words = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')
      if (!words && !el.matches(CONTROL)) continue
      if (!visible(el) || inFixed(el, card) || !sized(el)) continue
      const shared = intersect(boxFrom(el.getBoundingClientRect()), keep)
      if (!shared || widthOf(shared) <= OVERLAP_SLACK_PX || heightOf(shared) <= OVERLAP_SLACK_PX) continue
      out.push({ how: 'overlap', a: nameOf(el), b: buttons, shared: fromBox(shared) })
    }
  }
  return out
}

/* ------------------------------------------------------------ the plant */

/** The made-up faults the planted run must find, and the clean layouts it must not name, by `data-plant`. */
export const PLANT_FAULTS = { overlap: ['overlap-a', 'overlap-b'], covered: ['covered'], cut: ['cut'], grown: ['grown'] } as const
export const PLANT_CLEAN = { touch: ['touch-a', 'touch-b'], scrolled: ['scrolled'], icon: ['icon'] } as const

export interface PlantResult {
  ok: boolean
  found: Record<keyof typeof PLANT_FAULTS, boolean>
  clean: Record<keyof typeof PLANT_CLEAN, boolean>
  state: OverlapStateResult
}

/** Whether a read of the plant found each fault where it should, and named nothing clean. Pure: tested on plain findings. */
export function judgePlant(state: OverlapStateResult): PlantResult {
  const planted = (n: Named | undefined): string | undefined => n?.data['data-plant']
  const names = {
    overlap: state.overlaps.flatMap((o) => [planted(o.a), planted(o.b)]),
    covered: state.covered.map((c) => planted(c.control)),
    cut: state.cutOff.map((c) => planted(c.control)),
    sideways: state.sideways.map((s) => planted(s.element))
  }
  const anywhere = [...names.overlap, ...names.covered, ...names.cut, ...names.sideways, ...state.covered.map((c) => planted(c.by))]
  const found = {
    overlap: PLANT_FAULTS.overlap.every((n) => state.overlaps.some((o) => [planted(o.a), planted(o.b)].includes(n) && o.how === 'overlap')),
    covered: PLANT_FAULTS.covered.every((n) => names.covered.includes(n)),
    cut: PLANT_FAULTS.cut.every((n) => names.cut.includes(n)),
    grown: PLANT_FAULTS.grown.every((n) => names.cut.includes(n))
  }
  const clean = Object.fromEntries(
    (Object.entries(PLANT_CLEAN) as [keyof typeof PLANT_CLEAN, readonly string[]][]).map(([k, list]) => [k, !list.some((n) => anywhere.includes(n))])
  ) as PlantResult['clean']
  return { ok: Object.values(found).every(Boolean) && Object.values(clean).every(Boolean), found, clean, state }
}

/** The plant's markup: absolutely placed in a 160 px box, so it is the same at any column width over 200 px. */
const PLANT_HTML = `
  <button data-plant="overlap-a" style="position:absolute;left:0;top:0;width:60px;height:24px">a</button>
  <button data-plant="overlap-b" style="position:absolute;left:50px;top:6px;width:60px;height:24px">b</button>
  <button data-plant="covered" style="position:absolute;left:120px;top:0;width:60px;height:24px">c</button>
  <div style="position:absolute;left:112px;top:0;width:76px;height:24px;background:#888"></div>
  <div style="position:absolute;left:0;top:40px;width:100px;height:24px;overflow:hidden"><button data-plant="cut" style="display:block;width:120px;height:24px">cut</button></div>
  <button data-plant="touch-a" style="position:absolute;left:110px;top:40px;width:40px;height:24px">t</button>
  <button data-plant="touch-b" style="position:absolute;left:150px;top:40px;width:40px;height:24px">u</button>
  <div style="position:absolute;left:0;top:80px;width:100px;height:40px;overflow:auto"><div style="height:200px"></div><button data-plant="scrolled" style="display:block;height:20px">s</button></div>
  <button data-plant="icon" style="position:absolute;left:110px;top:80px;width:40px;height:24px"><svg width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16"></rect></svg></button>
  <div style="position:absolute;left:0;top:124px;width:100px;height:30px;overflow:hidden"><div data-plant="grown" style="height:60px;overflow:auto"><div style="height:40px"></div><button data-plant="grown-foot" style="display:block;height:20px">g</button></div></div>
`

/** Plant, read once, take out: whatever happens, the page is left as it was. */
export async function runPlant(): Promise<PlantResult> {
  const regions = windowRegions()
  const left = regions.left[0]
  if (!left) throw new Error('overlap check: no left column to plant in')
  const plant = document.createElement('div')
  plant.setAttribute('data-overlap-plant', '')
  plant.setAttribute('style', 'position:relative;flex:none;height:160px;overflow:visible')
  plant.innerHTML = PLANT_HTML
  left.insertBefore(plant, left.firstChild)
  try {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return judgePlant(readPage('planted', regions))
  } finally {
    plant.remove()
  }
}

/** Where a run is: read it while the run goes on, and its result once it is done. */
export interface OverlapProgress {
  running: boolean
  done: number
  of: number
  state: string | null
  result?: OverlapResult
  error?: string
}

const progress = (p: OverlapProgress): void => {
  ;(window as unknown as { __forgeOverlapLast: OverlapProgress }).__forgeOverlapLast = p
}

/** What a state needed on screen and does not have, or null: a state read without it would be clean for the wrong reason. */
function unmet(s: OverlapState): string | null {
  const regions = windowRegions()
  if (s.dock && !regions.left.some((left) => left.querySelector('[data-dock]'))) return `${s.state}: the Trimmer dock is not on screen after its recipe and homes`
  if (s.foldout) {
    const face = document.querySelector('[data-foldout]')?.getAttribute('data-foldout') ?? null
    if (face !== s.foldout) return `${s.state}: the fold-out panel shows ${JSON.stringify(face)}, not ${JSON.stringify(s.foldout)}`
  }
  for (const bar of s.bars ?? []) {
    if (document.querySelectorAll(`[data-${bar}-bar]`).length !== 1) return `${s.state}: the ${bar} bar is not on screen after its recipe`
    if (!regions.header.some((root) => root.matches(`[data-${bar}-bar]`))) return `${s.state}: the ${bar} bar is not among the window's top regions (census.ts windowRegions)`
  }
  if (s.words) {
    const drawn = document.querySelector('[data-foldout] [data-foldout-words]')
    const whose = drawn?.getAttribute('data-foldout-words') ?? null
    if (whose !== s.words) return `${s.state}: the Transcript tab shows ${whose ? `the ${whose}'s words` : 'no words'}, not the ${s.words}'s`
    if (drawn?.hasAttribute('data-foldout-empty')) return `${s.state}: the Transcript tab shows its line for nothing yet, not the ${s.words}'s words`
  }
  return null
}

export async function runOverlapCheck(options: OverlapOptions = {}): Promise<OverlapResult> {
  const started = performance.now()
  for (const name of options.states ?? []) {
    if (!OVERLAP_STATES.some((s) => s.state === name)) throw new Error(`overlap check: no state ${JSON.stringify(name)}; the states are ${OVERLAP_STATES.map((s) => s.state).join(', ')}`)
  }
  const chosen = OVERLAP_STATES.filter((s) => !options.states || options.states.includes(s.state))
  for (const s of chosen) for (const home of s.homes) if (!HOMES.includes(home)) throw new Error(`overlap check: ${s.state} names no home ${home}`)

  progress({ running: true, done: 0, of: chosen.length, state: null })
  const page = await censusPage()
  const states: OverlapStateResult[] = []
  const skipped: OverlapResult['skipped'] = []
  try {
    for (const [i, s] of chosen.entries()) {
      progress({ running: true, done: i, of: chosen.length, state: s.state })
      let close: (() => Promise<void>) | null = null
      try {
        await page.fresh()
        close = (await standCensusState(page.env, s.needs, s.homes)).close
        const missed = unmet(s)
        if (missed) throw new Error(missed)
        if (s.left) {
          const column = leftColumn.current
          if (!column) throw new Error(`${s.state}: the left column's Panel has no handle (App.tsx panelRef)`)
          const was = column.getSize().asPercentage
          column.resize(LEFT_MAX)
          try {
            await frames()
            const at = column.getSize().asPercentage
            if (Math.abs(at - parseFloat(LEFT_MAX)) > 0.5) throw new Error(`${s.state}: the left column went to ${at.toFixed(1)} %, not ${LEFT_MAX}`)
            states.push(readPage(s.state))
          } finally {
            column.resize(`${was}%`)
            await frames()
          }
        } else if (s.bars) {
          // The Mac's buttons are drawn only where the page says it is a Mac's (the bars' own rule); no state here is in full screen.
          const keep = windowButtonsBox(navigator.platform, false)
          states.push(readPage(s.state, windowRegions(), null, keep ? boxFrom(keep) : null))
        } else if (s.card) {
          const found = [...document.querySelectorAll(s.card)]
          if (found.length !== 1) throw new Error(`${s.state}: ${found.length} elements match ${s.card} after its recipe, not one`)
          states.push(readPage(s.state, { card: found }, found[0]))
        } else states.push(readPage(s.state))
      } catch (err) {
        skipped.push({ state: s.state, why: err instanceof Error ? err.message : String(err) })
      }
      if (close && !(options.keep && i === chosen.length - 1)) await close().catch(() => undefined)
    }
  } finally {
    if (!options.keep) await page.restore()
  }

  const count = (k: 'overlaps' | 'covered' | 'cutOff' | 'sideways'): number => states.reduce((n, s) => n + s[k].length, 0)
  const found = { overlaps: count('overlaps'), covered: count('covered'), cutOff: count('cutOff'), sideways: count('sideways') }
  const dirty = states.filter((s) => s.overlaps.length + s.covered.length + s.cutOff.length + s.sideways.length > 0).map((s) => s.state)
  const result: OverlapResult = {
    ok: skipped.length === 0 && dirty.length === 0,
    width: window.innerWidth,
    height: window.innerHeight,
    states,
    skipped,
    summary:
      `${states.length} states read at ${window.innerWidth}×${window.innerHeight}, ${skipped.length} skipped: ` +
      `${found.overlaps} overlaps, ${found.covered} covered, ${found.cutOff} cut off, ${found.sideways} sideways` +
      (dirty.length ? ` — in ${dirty.join(', ')}` : ''),
    ms: Math.round(performance.now() - started)
  }
  progress({ running: false, done: chosen.length, of: chosen.length, state: null, result })
  return result
}

type Last = { __forgeOverlapLast?: OverlapProgress }

/**
 * `window.__forgeOverlapCheck(options?)`. One run at a time: a second call
 * while one runs is refused, never started — its `censusPage()` would take
 * the first run's half-built state for the page's own and "restore" it.
 */
export function installOverlapCheck(): void {
  ;(window as unknown as { __forgeOverlapCheck: (o?: OverlapOptions) => Promise<OverlapResult | PlantResult> }).__forgeOverlapCheck = (options) => {
    const last = (window as unknown as Last).__forgeOverlapLast
    if (last?.running) {
      return Promise.reject(new Error(`an overlap check is already running (state ${last.done + 1} of ${last.of}${last.state ? `, ${last.state}` : ''}); read window.__forgeOverlapLast`))
    }
    if (options?.plant) return runPlant()
    const run = runOverlapCheck(options)
    run.catch((err: unknown) =>
      progress({ running: false, done: 0, of: 0, state: null, error: err instanceof Error ? err.message : String(err) })
    )
    return run
  }
}
