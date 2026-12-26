import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from '../App'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { installHarnessBridge } from './bridge'
import { installEvalRelay } from './evalRelay'
import { installMomentCheck } from './momentCheck'
import { installCensus } from './census'
import { installSwatch } from './swatch'
import { installClipItCheck } from './clipItCheck'
import { installBestClipsCheck } from './bestClipsCheck'
import { installReframeCheck } from './reframeCheck'
import { installHelperPackCheck } from './helperPackCheck'
import { installGraphicCheck } from './graphicCheck'
import { installLookCheck } from './lookCheck'
import { installFoldoutCheck } from './foldoutCheck'
import { installClipsLayoutCheck } from './clipsLayoutCheck'
import { installTileFileCheck } from './tileFileCheck'
import { installOverlapCheck } from './overlapCheck'
import { installCaptionLooksCheck } from './captionLooksCheck'
import { useEditor } from '../store'
import { usePad } from '../notepad'
import { useCatalog } from '../catalog'
import '../styles.css'

/**
 * The renderer, in a plain browser.
 *
 * Same App, same store, same components — only the bridge differs. Whatever the
 * harness shows about layout, panel logic or where an overlay lands is true of
 * the real app; whatever it shows about ffmpeg, the sidecar or exporting is not,
 * and those calls throw with a message saying so rather than faking a result.
 */
installHarnessBridge()

/* The Director eval's relay — tests/eval/relay.ts says why the harness carries it. */
installEvalRelay()

/* The moments' shader check — the one measurement that needs a GPU (docs/PLAN.md §7.4). */
installMomentCheck()

/* Every control, looked for on screen — docs/WINDOW.md §6 Step 0. */
installCensus()

/* The theme on one sheet — tiles, buttons, greys, accent (docs/WINDOW.md §6 Step 3). */
installSwatch()

/* Clip it from a link's transcript, pressed through on screen (docs/CLIPS.md §3b.8). */
installClipItCheck()

/* Best clips' cards and Clip it from a card, pressed through on screen with a model stub (docs/CLIPS.md §7.7). */
installBestClipsCheck()

/* Following the subject, pressed through and looked at on screen (docs/CLIPS.md §4.9). */
installReframeCheck()

/* The AI helper's one Install, pressed through every state of its Settings row (docs/CLIPS.md §3a.7). */
installHelperPackCheck()

/* The graphics engine's forks, measured before anything relies on them (docs/CLIPS.md §6.15, §6.11). */
installGraphicCheck()

/* "My look": saved, applied, undone, exported, imported and refused, on the page's store and bridge (docs/CLIPS.md §10). */
installLookCheck()

/* The fold-out panel beside the picture, opened, switched and closed, and the Preview never remounted (the clip maker's layout). */
installFoldoutCheck()

/* Best clips' two parts measured where they are: the URL tile's choices and the panel's cards, nothing cut or past an edge (the clip maker's layout, piece 2). */
installClipsLayoutCheck()

/* Your own video as the URL tile's source: Choose, Transcribe with Whisper, a run, Clip it, Analyse and a card's Clip it, pressed through on screen (the clip maker's lane 2, piece 2). */
installTileFileCheck()

/* Controls that sit on one another, are covered, cut off or scroll sideways, read state by state (the clip maker's layout, piece 4). */
installOverlapCheck()

/* Caption looks in turn: the look the preview draws lines 0, 5 and 10 in, against the export's layers and caption file (the clip maker's lane 3, piece 1). */
installCaptionLooksCheck()

/*
 * The store, reachable from a driving script.
 *
 * Setting a scenario up by clicking through the panels tests the panels, which
 * is often not the thing under examination — and a scenario that takes fifteen
 * clicks is a scenario nobody checks twice. This is the same store the app uses;
 * only the harness hands out a reference to it.
 */
;(window as unknown as { forgeStore: typeof useEditor }).forgeStore = useEditor

/*
 * The catalog too, for the same reason and one more.
 *
 * The asset library is the one thing the harness genuinely cannot have — the
 * bridge returns an empty transition list, because those 405 masks are files on
 * a disk the browser cannot reach. So the only way to drive a luma wipe here is
 * to put one in by hand, pointing at a mask the dev server will serve. Without
 * this the entire wipe path — 405 of the 413 transitions — is unreachable in
 * the one place it can be watched running.
 */
;(window as unknown as { forgeCatalog: typeof useCatalog }).forgeCatalog = useCatalog

/* The Notepad's store, a third one (src/renderer/src/notepad.ts). */
;(window as unknown as { forgePad: typeof usePad }).forgePad = usePad

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
