"""Child processes the AI helper runs, never code it imports.

A worker here is started as ``python -E -s -B -c <bootstrap>``, the
bootstrap setting its ``sys.path`` and running ``forge_sidecar.workers.<name>``
as ``__main__`` (capabilities/faces.py ``worker_command``), with its own
environment, and talks to the capability that started it through its
pipes and the files it writes. It lives apart because something in it must
not share the helper's process:

- ``mp_faces`` — the face finder (docs/CLIPS.md §4.3): a pass over a whole
  clip, which a cancel must be able to end at once and whose native code must
  not take the helper down. ``capabilities/faces.py`` reports a worker that
  died as ``Unavailable`` while the helper keeps answering. ``blaze_face`` is
  its detector and ``tflite_onnx`` reads the detector's file.
- ``mdx_split`` — a sound's voice and its music (its own words say why).

Nothing in this package is imported by the helper. A worker that cannot
import its library exits, and the capability that ran it answers that request
``Unavailable``: the worker's own import is the real check, made per run, not
a degraded row in ``system.hello`` (registration only asks
``importlib.util.find_spec``).
"""
