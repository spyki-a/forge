"""Split a photograph into depth planes for 2.5D parallax.

The effect this serves is a camera moving *through* a still rather than across
it: near things must traverse the frame faster than far things, and that one cue
is the whole difference between a place and a slideshow.

Why planes rather than a per-pixel depth warp — see docs/PARALLAX.md §3. The
short version is that planes let preview (drawImage) and render (ffmpeg
zoompan + overlay) be the *same operation*, so the export cannot disagree with
what was on screen, and the whole effect stays on render tier 1.

This is a bake: slow, once per photo, cached by content hash. Nothing here runs
at render time.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import subprocess
import threading
from collections.abc import Iterator
from typing import Any

from .. import media, quiet_ort
from ..rpc import Context, Server, Unavailable

# Bump when the output format or the algorithm changes, so stale bakes are not
# silently reused. It is part of the cache key.
BAKE_VERSION = 4

REPO = "onnx-community/depth-anything-v2-small"
"""Depth Anything V2 Small, Apache-2.0 (Base and Large are CC-BY-NC-4.0).

Only coarse layer boundaries are needed here, not metric depth, so the small
checkpoint is not a compromise — see docs/PARALLAX.md §3.
"""

REVISION = "4472b7362082ad9968fee890ca0f1e5aca36b93d"
"""The commit every machine downloads (media.download refuses a branch name):
the one the app's own cache already held on 2026-10-08, so an existing cache
is used as it is and a new machine gets the same bytes."""

VARIANTS = {
    "quantized": "onnx/model_quantized.onnx",  # ~27MB
    "fp32": "onnx/model.onnx",  # ~99MB
}
DEFAULT_VARIANT = "quantized"

INPUT_SIZE = 518
"""DPT patches are 14px, so both input dimensions must be multiples of 14."""

PATCH = 14

# ImageNet statistics, from the model's own preprocessor_config.json.
IMAGE_MEAN = (0.485, 0.456, 0.406)
IMAGE_STD = (0.229, 0.224, 0.225)

MATTE_REPO = "onnx-community/BiRefNet_lite"
"""BiRefNet, MIT — the subject cutout.

Salient-object segmentation, not a person detector: on a portrait the salient
object IS the person, but on a scene with no dominant subject it returns almost
nothing, which the caller has to handle rather than assume away.

The hard part of matting is temporal stability, and that is a *video* problem
(docs/STACK.md §3). On a single photograph it does not exist, which is why a
permissive, high-quality matte is available here and not for footage.
"""
MATTE_REVISION = "de15b22ba131738a16dff04aab8bdf8dc32e3ac1"
"""Pinned as REVISION is: the commit in the app's cache on 2026-10-08."""
MATTE_VARIANTS = {"fp16": "onnx/model_fp16.onnx", "fp32": "onnx/model.onnx"}
DEFAULT_MATTE_VARIANT = "fp16"
MATTE_SIZE = 1024
"""BiRefNet takes a fixed square; the aspect is restored when the mask is
resized back, and the feather hides the resampling."""

MIN_SUBJECT = 0.01
MAX_SUBJECT = 0.92
"""A matte covering almost nothing, or almost everything, has not found a
subject — it has found the whole photograph or a speck. Either way the depth
clustering is the better answer."""

DEFAULT_LAYERS = 3
MAX_WORKING_SIZE = 2048
"""Cap the long side. Beyond this the bake gets slow for no visible gain — the
render already caps zoompan input at 2560x1440."""

FILL_FRACTION = 0.06
"""How far a layer is extended behind the ones in front of it, as a fraction of
the long side.

Only a narrow band behind each edge is ever revealed, so filling further wastes
time and invents more than it needs to. It must however cover the widest gap the
renderer can open between two planes — `MAX_PARALLAX_AMOUNT` in
shared/render/motion.ts is derived from this number, so the two stay in step."""

FLAT_THRESHOLD = 0.15
"""Minimum spread between the nearest and farthest plane, in normalised depth.

Below this the photograph has no depth structure to separate — a flat-lay, a
wall, a distant crowd. Reported rather than forced, so the caller can fall back
to an ordinary Ken Burns move instead of shipping a melted one."""

_session_lock = threading.Lock()
_sessions: dict[str, Any] = {}

MATTE_REST_S = 30.0
"""How long the subject model stays in memory after the last matte.

A process that has cut one picture holds 8.1 GB of its own, and 80 MB once the
session is dropped, after every rest and not only the first (measured as the
whole footprint over four cuts, 2026-12-26). On a Mac that takes a switch the
app starts the helper with (helperPython.ts ``MallocLargeCache``). Long enough
that a row of pictures, one request each, builds the session once."""

_matte_lock = threading.RLock()
"""Held for a whole matte. Every request has a thread of its own (rpc.py) and a
Stop answers at once while the matte already running goes on, so without it the
next press ran a second one beside it, 8.1 GB each."""
_matte_rest: threading.Timer | None = None


@contextlib.contextmanager
def matte_turn(context: Context | None = None) -> Iterator[None]:
    """The one matte at a time. A wait for another's can be cancelled, and tells
    the window by a progress with no number."""
    if not _matte_lock.acquire(blocking=False):
        if context is not None:
            context.progress(None, "finishing the last picture")
        while not _matte_lock.acquire(timeout=0.2):
            if context is not None:
                context.raise_if_cancelled()
    try:
        yield
    finally:
        _matte_lock.release()


def _drop_matte_session() -> None:
    # One running now starts the rest again when it ends.
    if not _matte_lock.acquire(blocking=False):
        return
    try:
        with _session_lock:
            for key in [k for k in _sessions if k.startswith("matte:")]:
                del _sessions[key]
    finally:
        _matte_lock.release()


def _rest_matte_session() -> None:
    """Drop the subject model `MATTE_REST_S` from now, unless another matte runs before that."""
    global _matte_rest
    with _session_lock:
        if _matte_rest is not None:
            _matte_rest.cancel()
        _matte_rest = threading.Timer(MATTE_REST_S, _drop_matte_session)
        _matte_rest.daemon = True
        _matte_rest.start()


def _cache_dir() -> str:
    """Where bakes go: ``media.cache_dir("parallax")``, under the app's userData.

    It defaulted to ``~/.cache/forge/parallax``, which nothing evicts (264 MB
    measured on the development Mac) against docs/SIDECAR.md's own rule. Bakes
    made there before stay there, untouched (docs/CLIPS.md §16.24); a project
    whose planes are there keeps finding them, because it stores their paths.
    """
    return media.cache_dir("parallax")


def _session(variant: str, context: Context | None = None) -> Any:
    ort = quiet_ort.load()

    with _session_lock:
        if variant not in _sessions:
            # Say so, with the bytes. The first bake on a new machine fetches
            # ~27MB, and reporting it as "estimating depth" made a working
            # download look exactly like a frozen app. Between the bake's
            # "loading the depth model" (0.2) and "estimating depth" (0.3).
            path = media.download(
                REPO, VARIANTS[variant], REVISION, context, "the depth model", (0.2, 0.3)
            )
            options = ort.SessionOptions()
            # A bake competes with playback and the UI; leave the machine usable.
            options.intra_op_num_threads = max(1, (os.cpu_count() or 4) // 2)
            _sessions[variant] = ort.InferenceSession(
                path, options, providers=["CPUExecutionProvider"]
            )
        return _sessions[variant]


def _matte_session(variant: str, context: Context | None = None) -> Any:
    ort = quiet_ort.load()

    key = f"matte:{variant}"
    with _session_lock:
        if key not in _sessions:
            # ~115MB on first use, between "finding the subject" (0.55) and
            # the planes (0.58).
            path = media.download(
                MATTE_REPO, MATTE_VARIANTS[variant], MATTE_REVISION, context,
                "the subject model", (0.55, 0.58),
            )
            options = ort.SessionOptions()
            options.intra_op_num_threads = max(1, (os.cpu_count() or 4) // 2)
            # On, the process holds 13.7 GB from the second picture on; off, 8.1
            # on every one, no slower, and the same matte to the last bit
            # (footprints on a 16 GB Mac, 2026-12-26).
            options.enable_mem_pattern = False
            _sessions[key] = ort.InferenceSession(
                path, options, providers=["CPUExecutionProvider"]
            )
        return _sessions[key]


def _write_rgba(path: str, ffmpeg: str, rgba: "Any") -> None:
    height, width = rgba.shape[:2]
    result = subprocess.run(
        [ffmpeg, "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
         "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{width}x{height}",
         "-i", "pipe:0", "-frames:v", "1", path],
        input=rgba.tobytes(), capture_output=True, check=False, **media._NO_WINDOW,
    )
    if result.returncode != 0:
        message = result.stderr.decode("utf-8", "replace").strip()
        raise ValueError(message or f"ffmpeg could not write {path}")


def _estimate_depth(
    rgb: "Any", variant: str, ffmpeg: str, path: str, context: Context | None = None
) -> "Any":
    """Disparity map at the model's own resolution. Higher means nearer.

    Verified against real photographs rather than assumed: sky reads ~0.0 and
    near ground 2.5-4.8. Getting this backwards would put the background in
    front of the subject, and would do it silently.
    """
    import numpy as np

    height, width = rgb.shape[:2]
    scale = INPUT_SIZE / max(width, height)
    target_w = max(PATCH, round(width * scale / PATCH) * PATCH)
    target_h = max(PATCH, round(height * scale / PATCH) * PATCH)

    # Re-decode at the model size rather than resampling in numpy: ffmpeg's
    # bicubic is better than anything written here would be.
    small = media.decode_rgb(path, ffmpeg, target_w, target_h).astype(np.float32) / 255.0
    mean = np.array(IMAGE_MEAN, dtype=np.float32)
    std = np.array(IMAGE_STD, dtype=np.float32)
    tensor = np.ascontiguousarray(
        ((small - mean) / std).transpose(2, 0, 1)[None]
    )

    session = _session(variant, context)
    if context is not None:
        context.progress(0.3, "estimating depth")
    name = session.get_inputs()[0].name
    return np.squeeze(session.run(None, {name: tensor})[0]).astype(np.float32)


def _subject_matte(
    path: str, ffmpeg: str, variant: str, context: Context | None = None
) -> "Any":
    """Soft mask of the photograph's subject, at the model's own square size."""
    return _matte_of(media.decode_rgb(path, ffmpeg, MATTE_SIZE, MATTE_SIZE), variant, context)


def _matte_of(rgb: "Any", variant: str, context: Context | None = None) -> "Any":
    """Soft mask of an RGB frame already decoded at MATTE_SIZE square (uint8).

    The one tensor path, shared with salient.py (docs/CLIPS.md §4.4), which
    decodes a video frame at a time rather than a photograph.
    """
    import numpy as np

    small = rgb.astype(np.float32) / 255.0
    mean = np.array(IMAGE_MEAN, dtype=np.float32)
    std = np.array(IMAGE_STD, dtype=np.float32)
    tensor = np.ascontiguousarray(((small - mean) / std).transpose(2, 0, 1)[None])

    with matte_turn(context):
        try:
            session = _matte_session(variant, context)
            name = session.get_inputs()[0].name
            mask = np.squeeze(session.run(None, {name: tensor})[-1]).astype(np.float32)
        finally:
            _rest_matte_session()
    # Some exports emit logits rather than probabilities.
    if mask.min() < 0.0 or mask.max() > 1.0:
        mask = 1.0 / (1.0 + np.exp(-mask))
    return np.clip(mask, 0.0, 1.0)


def _resize_nearest(array: "Any", width: int, height: int) -> "Any":
    """Depth is smooth and about to be thresholded, so index resampling is fine."""
    import numpy as np

    ys = (np.arange(height) * (array.shape[0] / height)).astype(np.int32)
    xs = (np.arange(width) * (array.shape[1] / width)).astype(np.int32)
    ys = np.clip(ys, 0, array.shape[0] - 1)
    xs = np.clip(xs, 0, array.shape[1] - 1)
    return array[ys][:, xs]


def _mask_box(mask: "Any", trim: float = 0.01) -> "dict[str, float] | None":
    """The subject's bounding box, normalised 0..1.

    Trimmed rather than exact. A matte often leaves a faint halo or a wisp of
    hair a long way from the body, and a bounding box drawn around the outermost
    lit pixel would be dragged out to it — which shows up as a close-up framed
    too wide for no visible reason. Rows and columns holding under `trim` of the
    busiest one are treated as fringe.
    """
    import numpy as np

    rows = mask.sum(axis=1).astype(np.float64)
    cols = mask.sum(axis=0).astype(np.float64)
    if rows.max() <= 0 or cols.max() <= 0:
        return None

    ys = np.nonzero(rows >= rows.max() * trim)[0]
    xs = np.nonzero(cols >= cols.max() * trim)[0]
    if ys.size == 0 or xs.size == 0:
        return None

    height, width = mask.shape[:2]
    return {
        "x": round(float(xs[0]) / width, 4),
        "y": round(float(ys[0]) / height, 4),
        "width": round(float(xs[-1] - xs[0] + 1) / width, 4),
        "height": round(float(ys[-1] - ys[0] + 1) / height, 4),
    }


def _cluster_depth(depth: "Any", layers: int) -> tuple["Any", "Any"]:
    """Split depth into planes at its own natural breaks.

    Fixed quantiles would always produce the requested number of planes, even on
    a photograph that has one — inventing a foreground where none exists. 1-D
    k-means finds where the image actually separates, and how far apart the
    centres land is then a usable measure of whether it separated at all.
    """
    import numpy as np
    from scipy.cluster.vq import kmeans2

    flat = depth.reshape(-1, 1)
    # Subsample: the centres are identical and it is far quicker.
    step = max(1, flat.shape[0] // 50_000)
    sample = flat[::step]

    seed = np.random.default_rng(0)
    centres, _ = kmeans2(sample, layers, minit="++", seed=seed, missing="warn")
    centres = np.sort(centres.ravel())

    # Assign every pixel to its nearest centre.
    boundaries = (centres[:-1] + centres[1:]) / 2
    assignment = np.digitize(depth, boundaries)
    return assignment.astype(np.int32), centres


def _clean_mask(mask: "Any", min_pixels: int) -> "Any":
    """Drop speckle and close pinholes.

    Raw per-pixel assignment scatters isolated pixels across the image; each one
    becomes a single-pixel plane that moves at the wrong rate and reads as noise.
    """
    from scipy import ndimage

    closed = ndimage.binary_closing(mask, structure=ndimage.generate_binary_structure(2, 2), iterations=2)
    labelled, count = ndimage.label(closed)
    if count == 0:
        return closed
    sizes = ndimage.sum_labels(closed, labelled, index=range(1, count + 1))
    keep = {i + 1 for i, size in enumerate(sizes) if size >= min_pixels}
    if not keep:
        return closed
    return __import__("numpy").isin(labelled, list(keep))


def _fill_from_nearest(rgb: "Any", known: "Any", within: "Any") -> "Any":
    """Paint unknown pixels with their nearest known colour.

    This is the hole behind each plane — the part of the scene the camera never
    saw, because something was standing in front of it. At a 3-4% camera move
    the revealed band is tens of pixels wide, so a nearest-neighbour fill
    followed by a blur is indistinguishable from a learned inpainter and costs
    nothing. The layer format does not change if one is swapped in later.
    """
    import numpy as np
    from scipy import ndimage

    holes = within & ~known
    if not holes.any():
        return rgb

    # EDT on the complement gives, for every pixel, the coordinates of the
    # closest pixel that *is* known.
    _, indices = ndimage.distance_transform_edt(~known, return_indices=True)
    filled = rgb.copy()
    ys, xs = indices[0][holes], indices[1][holes]
    filled[holes] = rgb[ys, xs]

    # Nearest-neighbour fill produces radial streaks. A blur confined to the
    # filled region turns them into plausible out-of-focus background.
    blurred = np.stack(
        [ndimage.gaussian_filter(filled[..., c].astype(np.float32), 6) for c in range(3)],
        axis=-1,
    )
    filled[holes] = blurred[holes].astype(np.uint8)
    return filled


def _content_key(path: str, layers: int, variant: str) -> str:
    digest = hashlib.sha1()
    digest.update(f"v{BAKE_VERSION}:{layers}:{variant}:".encode())
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()[:16]


def register(server: Server) -> None:
    try:
        import numpy  # noqa: F401
        quiet_ort.load()
        import scipy  # noqa: F401
        from huggingface_hub import hf_hub_download  # noqa: F401
    except ImportError as exc:
        raise Unavailable(f"depth dependencies are not installed: {exc}") from exc

    def layers_of(params: dict[str, Any], context: Context) -> dict[str, Any]:
        import numpy as np
        from scipy import ndimage

        path = params.get("path")
        if not isinstance(path, str) or not os.path.isfile(path):
            raise ValueError(f"No such image: {path!r}")

        ffmpeg = params.get("ffmpeg")
        ffprobe = params.get("ffprobe")
        if not isinstance(ffmpeg, str) or not isinstance(ffprobe, str):
            raise ValueError("Depth baking needs the paths to ffmpeg and ffprobe")

        count = params.get("layers")
        count = int(count) if isinstance(count, (int, float)) else DEFAULT_LAYERS
        count = max(2, min(4, count))

        variant = params.get("model")
        variant = variant if variant in VARIANTS else DEFAULT_VARIANT

        # Cutting the subject out properly is what makes an anchored shake hold
        # a person still rather than a depth band that happens to contain them.
        subject = params.get("subject")
        subject = True if subject is None else bool(subject)

        key = _content_key(path, count, variant + (":subject" if subject else ""))
        out_dir = os.path.join(_cache_dir(), key)
        manifest_path = os.path.join(out_dir, "manifest.json")

        if os.path.isfile(manifest_path):
            try:
                with open(manifest_path, encoding="utf-8") as handle:
                    cached = json.load(handle)
                if all(os.path.isfile(layer["file"]) for layer in cached["layers"]):
                    return {**cached, "cached": True}
            except (OSError, KeyError, ValueError):
                pass  # Rebuild rather than trust a half-written bake.

        os.makedirs(out_dir, exist_ok=True)

        context.progress(0.05, "reading the photo")
        upright = media.probe_upright(path, ffprobe)
        source_w, source_h = upright["width"], upright["height"]
        scale = min(1.0, MAX_WORKING_SIZE / max(source_w, source_h))
        # Even dimensions keep every downstream encoder happy.
        width = max(2, int(source_w * scale) // 2 * 2)
        height = max(2, int(source_h * scale) // 2 * 2)
        rgb = media.decode_rgb(path, ffmpeg, width, height)

        context.raise_if_cancelled()
        context.progress(0.2, "loading the depth model")
        disparity = _estimate_depth(rgb, variant, ffmpeg, path, context)
        depth = _resize_nearest(disparity, width, height)

        span = float(depth.max() - depth.min())
        if span <= 1e-6:
            return {
                "width": width, "height": height, "separated": False,
                "spread": 0.0, "layers": [], "cached": False,
                "reason": "this photo has no depth variation at all",
            }
        normalised = (depth - depth.min()) / span

        context.raise_if_cancelled()
        context.progress(0.45, "finding the planes")
        assignment, centres = _cluster_depth(normalised, count)

        # How far apart the planes actually sit. A flat-lay or a wall clusters
        # into bands a few percent apart, which is not depth.
        spread = float(centres[-1] - centres[0])
        separated = spread >= FLAT_THRESHOLD

        radius = max(8, int(FILL_FRACTION * max(width, height)))
        min_pixels = max(64, int(0.0004 * width * height))
        structure = ndimage.generate_binary_structure(2, 2)

        context.progress(0.6, "cutting the planes")
        masks = []
        for index in range(count):
            mask = _clean_mask(assignment == index, min_pixels)
            masks.append(mask)

        """Replace the front plane with a real subject cutout when we have one."""
        subject_used = False
        subject_box = None
        if subject:
            try:
                context.progress(0.55, "finding the subject")
                soft = _subject_matte(path, ffmpeg, DEFAULT_MATTE_VARIANT, context)
                cut = _resize_nearest(soft, width, height) > 0.5
                share = float(cut.mean())
                if MIN_SUBJECT <= share <= MAX_SUBJECT:
                    cut = _clean_mask(cut, min_pixels)
                    # The subject owns its pixels outright; every other plane
                    # gives them up, so nothing is drawn twice.
                    for index in range(count - 1):
                        masks[index] = masks[index] & ~cut
                    masks[count - 1] = cut
                    subject_used = True
                    # Where the person is, not just that there is one. Without
                    # it every crop of the photograph is a guess: a close-up
                    # framed on the middle of the frame lands on their waist.
                    subject_box = _mask_box(cut)
                else:
                    context.progress(0.58, "no clear subject — using depth alone")
            except Exception as exc:  # noqa: BLE001 - a matte is an upgrade, not a requirement
                context.progress(0.58, f"subject model unavailable ({exc})")

        # Anything no plane claimed after cleaning falls to the back, so the
        # composite is always gap-free.
        claimed = np.zeros((height, width), dtype=bool)
        for mask in masks[1:]:
            claimed |= mask
        masks[0] = ~claimed

        written = []
        for index in range(count):
            context.raise_if_cancelled()
            context.progress(0.6 + 0.3 * (index + 1) / count, f"filling plane {index + 1}")

            own = masks[index]
            nearer = np.zeros((height, width), dtype=bool)
            for other in masks[index + 1:]:
                nearer |= other

            if index == 0:
                # The backdrop is opaque and full-frame: everything in front of
                # it will move, and there must be something behind.
                support = np.ones((height, width), dtype=bool)
            else:
                # Extend only into the band the nearer planes will uncover.
                grown = ndimage.binary_dilation(own, structure, iterations=radius // 2)
                support = own | (grown & nearer)

            rgba = np.zeros((height, width, 4), dtype=np.uint8)
            rgba[..., :3] = _fill_from_nearest(rgb, own, support)

            if index == 0:
                rgba[..., 3] = 255
            else:
                # Feather the cutout: a hard edge on a moving plane reads as a
                # sticker, and the depth boundary is approximate anyway.
                alpha = ndimage.gaussian_filter(support.astype(np.float32), 1.5)
                rgba[..., 3] = np.clip(alpha * 255, 0, 255).astype(np.uint8)

            file_path = os.path.join(out_dir, f"plane{index}.png")
            _write_rgba(file_path, ffmpeg, rgba)
            # A matted subject is definitively the front: pinning it to 1.0
            # makes an anchored shake hold it perfectly still, rather than
            # merely slowly, and drives it hardest under parallax.
            plane_depth = (
                1.0 if (subject_used and index == count - 1) else float(centres[index])
            )
            written.append({
                "file": file_path,
                "index": index,
                # 0 = farthest, 1 = nearest. This is what sets each plane's
                # parallax rate at render time.
                "depth": round(plane_depth, 4),
                "coverage": round(float(own.mean()), 4),
            })

        manifest = {
            "width": width,
            "height": height,
            # A real subject cutout is a separation even on a flat backdrop —
            # a portrait against a plain wall has almost no depth spread and is
            # exactly the case anchored shake is for.
            "separated": separated or subject_used,
            "spread": round(spread, 4),
            "layers": written,
            "model": variant,
            "subject": subject_used,
            # Normalised 0..1, so it reads the same against the working size,
            # the photograph's own pixels, or a thumbnail.
            **({"subjectBox": subject_box} if subject_box else {}),
            "version": BAKE_VERSION,
            **({} if separated else {
                "reason": "this photo is too flat to separate — the planes would all move together"
            }),
        }
        with open(manifest_path, "w", encoding="utf-8") as handle:
            json.dump(manifest, handle, indent=1)

        context.progress(1.0, "done")
        return {**manifest, "cached": False}

    server.register("depth.layers", layers_of)
