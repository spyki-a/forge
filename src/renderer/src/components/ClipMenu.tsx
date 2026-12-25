import { useEffect, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { LOOK_STRENGTH } from '@shared/render/looks'
import { SPEED_PRESETS, clipSpeed, formatSpeed } from '@shared/render/speed'
import { VOICES } from '@shared/render/voice'
import { SPLIT_AGAIN_TITLE, SPLIT_LABEL, SPLIT_TITLE, splitOffer, type SplitOffer } from '@shared/edit/splitVocals'
import { SPLIT_BUSY, splitNote } from '@shared/splitModel'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { useEditor } from '../store'
import { MENU_WIDTH, MenuDivider, MenuItem as Item, MenuShell, SUBMENU_WIDTH, Submenu, menuHeight, swallowSecondPress, useMenuDismiss } from './ui/Menu'

/**
 * The right-click menu on a clip.
 *
 * There was no context menu anywhere, so every action was reachable only by a
 * keyboard shortcut nobody had been told about, and the two things people
 * actually reach for on a clip — *make this faster* and *make this sound
 * different* — were reachable only by finding the right panel first. A menu is
 * how a shortcut becomes discoverable: it names the gesture, shows its key, and
 * puts the effects one press away from the thing they apply to, which is where
 * CapCut puts them and why people find them there.
 *
 * Positioned where the pointer was, and flipped when that would put it past an
 * edge — a menu with items off the window is a menu with items nobody can click.
 */

export interface ClipMenuTarget {
  clipId: string
  x: number
  y: number
  /** The frame under the pointer, kept inside the clip (shared/edit/snap.ts `splitFrameAt`): where "Split here" cuts. */
  frame: number
}

/**
 * Is the voice splitter on disk? Asked once the AI helper can split and nobody
 * knows; never downloads. The timeline asks as soon as it can, so that by the
 * first right-click the item has its second line and does not grow under the
 * pointer; the item asks again after an ask that failed.
 */
export function useSplitModelAsked(): boolean {
  const canSplit = useEditor((s) => helperCan(s.helperStatus, SIDECAR_METHODS.split))
  const unknown = useEditor((s) => s.splitModel === null)
  const ask = useEditor((s) => s.refreshSplitModel)
  useEffect(() => {
    if (canSplit && unknown) void ask()
  }, [canSplit, unknown, ask])
  return canSplit
}

/** Split vocals and music on a clip that is offered it: a press, or greyed with why. */
function SplitItem({ clipId, offer, onClose }: { clipId: string; offer: SplitOffer; onClose: () => void }): ReactNode {
  const running = useEditor((s) => s.splitting !== null)
  const model = useEditor((s) => s.splitModel)
  const splitVocals = useEditor((s) => s.splitVocals)
  const helper = useSplitModelAsked()
  const why = !offer.ok ? offer.why : running ? SPLIT_BUSY : null
  const again = offer.ok && offer.ask.again
  return (
    <Item
      label={SPLIT_LABEL}
      note={why === null ? (splitNote({ helper, again, model }) ?? undefined) : undefined}
      // Greyed too for the moment its size is not known: only a press that showed it may fetch.
      disabled={why !== null || (helper && model === null)}
      title={why ?? (again ? SPLIT_AGAIN_TITLE : SPLIT_TITLE)}
      data={['clip-menu-item', 'split-vocals']}
      onClick={(event) => {
        void splitVocals(clipId)
        swallowSecondPress(event)
        onClose()
      }}
    />
  )
}

export function ClipMenu({
  target,
  onClose
}: {
  target: ClipMenuTarget
  onClose: () => void
}): ReactNode {
  const store = useEditor
  const project = useEditor((s) => s.project)

  /*
   * The built-in looks, which are .cube FILES the main process writes on first
   * use — so the menu asks for the same list the Inspector does rather than
   * reading `LOOKS` directly, whose entries have no file to point a LUT at.
   */
  const [looks, setLooks] = useState<{ id: string; name: string; file: string }[]>([])
  useEffect(() => {
    void window.forge
      .builtInLooks()
      .then(setLooks)
      .catch(() => setLooks([]))
  }, [])

  // Any click elsewhere, or Escape, closes it.
  useMenuDismiss(onClose)

  const clip = project.clips.find((c) => c.id === target.clipId)
  const asset = clip ? project.assets.find((a) => a.id === clip.assetId) : undefined
  const track = clip ? project.tracks.find((t) => t.id === clip.trackId) : undefined
  if (!clip) return null

  /*
   * What this clip can actually be given.
   *
   * A photograph has no rate to change and no sound to retune, so offering
   * either would be a control that cannot do anything — the same reasoning
   * `withClipSpeed` already applies when it refuses a still.
   */
  const hasSound = Boolean(asset?.hasAudio)
  const hasRate = asset?.kind !== 'image'
  const hasPicture = track?.kind === 'video'
  const speed = clipSpeed(clip)
  const canDetach = hasPicture && hasSound && !clip.audioDetached
  const offer = splitOffer(project, clip.id)
  /*
   * The room this face needs, its rows counted: seven are always there. It was
   * 330 for every clip, and the last rows of a video's stood below the
   * window's edge; the tallest face's for every clip would lift a photo's
   * short menu well off the pointer. tests/renderer/splitVocals.test.tsx
   * counts what is drawn. The 8 is what it keeps from the window's foot, as
   * from its head.
   */
  const height =
    8 +
    menuHeight({
      rows: 7 + [hasRate, hasSound, hasPicture, clip.duration >= 2, canDetach || clip.audioDetached, offer].filter(Boolean).length,
      notes: !offer ? 0 : offer.ok && offer.ask.again ? 2 : 1,
      dividers: 3
    })

  const mod = navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl'
  const run = (fn: () => void) => (): void => {
    fn()
    onClose()
  }

  return (
    <MenuShell x={target.x} y={target.y} room={{ width: MENU_WIDTH + SUBMENU_WIDTH, height }}>
      <Item label="Cut" keys={`${mod}X`} onClick={run(() => store.getState().cutSelection())} />
      <Item label="Copy" keys={`${mod}C`} onClick={run(() => store.getState().copySelection())} />
      <Item
        label="Duplicate"
        keys={`${mod}D`}
        onClick={run(() => void store.getState().duplicateSelection())}
      />
      <Item
        label="Paste"
        keys={`${mod}V`}
        onClick={run(() => void store.getState().pasteClipboard())}
      />

      <MenuDivider />

      {hasRate && (
        <Submenu label="Speed" detail={formatSpeed(speed)}>
          {SPEED_PRESETS.map((preset) => (
            <Item
              key={preset}
              label={formatSpeed(preset)}
              ticked={Math.abs(speed - preset) < 0.001}
              onClick={run(() => store.getState().setClipSpeed(target.clipId, preset))}
            />
          ))}
          {/*
            Smooth slow invents the in-between frames instead of repeating
            them. Measured at 41x the render time (render/speed.ts), so it is
            offered where the choice is being made rather than turned on
            quietly for anyone who slows a clip down.
          */}
          {speed < 1 && (
            <>
              <MenuDivider />
              <Item
                label="Smooth slow motion"
                ticked={Boolean(clip.smoothSlow)}
                onClick={run(() =>
                  store.getState().setClipSpeed(target.clipId, speed, !clip.smoothSlow)
                )}
              />
            </>
          )}
        </Submenu>
      )}

      {hasSound && (
        <Submenu
          label="Voice"
          detail={VOICES.find((v) => v.id === clip.voice?.id)?.name ?? 'None'}
        >
          <Item
            label="None"
            ticked={!clip.voice}
            onClick={run(() => store.getState().setVoice(target.clipId, null))}
          />
          <MenuDivider />
          {/* Tight, so that it stays on one line: with two, the list is taller than a submenu may be and scrolls. */}
          <div className="pb-0.5 pl-3 pr-1 text-[10px] leading-tight tracking-tight text-ink-500">
            Pitch sounds cleaner in the export
          </div>
          {VOICES.map((voice) => (
            <button
              key={voice.id}
              onClick={run(() => store.getState().setVoice(target.clipId, voice.id))}
              className="flex w-full items-start gap-1.5 px-3 py-1.5 text-left transition-colors hover:bg-ink-700"
            >
              <Check
                size={11}
                className={`mt-0.5 ${clip.voice?.id === voice.id ? 'text-accent-400' : 'opacity-0'}`}
              />
              <span>
                <span className="block text-[12px] text-ink-200">{voice.name}</span>
                <span className="block text-[10px] leading-tight text-ink-500">{voice.hint}</span>
              </span>
            </button>
          ))}
        </Submenu>
      )}

      {hasPicture && (
        <Submenu label="Look" detail={clip.color.lut?.name ?? 'None'}>
          <Item
            label="None"
            ticked={!clip.color.lut}
            onClick={run(() => store.getState().setColor(target.clipId, { lut: undefined }))}
          />
          <MenuDivider />
          {looks.map((look) => (
            <Item
              key={look.id}
              label={look.name}
              ticked={clip.color.lut?.name === look.name}
              onClick={run(() =>
                store.getState().setColor(target.clipId, {
                  // Matching the Inspector: a look at full strength is the
                  // commonest way a grade goes wrong.
                  lut: { file: look.file, name: look.name, intensity: LOOK_STRENGTH }
                })
              )}
            />
          ))}
        </Submenu>
      )}

      <MenuDivider />

      {/*
        Here: the clicked clip, at the frame under the pointer, whatever else
        is selected and wherever the playhead is (which does not move). S
        still splits at the playhead. A clip under two frames has no frame
        inside it to cut at.
      */}
      {clip.duration >= 2 && (
        <Item label="Split here" keys="S" onClick={run(() => store.getState().splitAt(target.frame, target.clipId))} />
      )}
      {/*
        Detach audio — the other half of what A5 left out of this menu until
        it existed. Offered only where it means something: a picture that has
        sound of its own, on a video track.
      */}
      {canDetach && (
        <Item
          label="Detach audio"
          onClick={run(() => store.getState().detachAudio(target.clipId))}
        />
      )}
      {clip.audioDetached && (
        <Item
          label="Restore its own sound"
          onClick={run(() => store.getState().reattachAudio(target.clipId))}
        />
      )}
      {offer && <SplitItem clipId={target.clipId} offer={offer} onClose={onClose} />}
      <Item label="Select all" keys={`${mod}A`} onClick={run(() => store.getState().selectAll())} />

      <MenuDivider />

      <Item label="Delete" keys="⌫" danger onClick={run(() => store.getState().deleteSelection())} />
      <Item
        label="Ripple delete"
        keys="⇧⌫"
        danger
        onClick={run(() => store.getState().rippleDeleteSelection())}
      />
    </MenuShell>
  )
}
