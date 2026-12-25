"""The face finder's file read and written again (sidecar/forge_sidecar/workers/tflite_onnx.py).

The real file is a download, so it is not here: a small network is written by hand, in the same format, with every one
of the nine operators the real one has. Its sides, steps and paddings differ down and across, before and after, so that a
pair taken the wrong way round shows, and it has steps that pad and steps that do not where the two answer differently.
The ONNX bytes made of it are pinned by their sha256, which a bare interpreter checks too, and where numpy is there the
answers are compared with the same steps written out in numpy, in TensorFlow Lite's own order of the sides. The real
file's sha256 is held by tests/integration/faces.int.test.ts, on a machine that has it.

Standard library only: unittest, no pytest. ``Net`` is used by test_blaze_face.py too.
"""

from __future__ import annotations

import hashlib
import random
import struct
import unittest

from forge_sidecar.workers import tflite_onnx
from forge_sidecar.workers.tflite_onnx import onnx_from_tflite

NUMBER = {name: number for number, name in enumerate(tflite_onnx.BUILTIN)}


def flatbuffer(root: dict) -> bytes:
    """A flatbuffer: a dict is a table by field number, a list of dicts or of ints a list, a str or bytes a run of bytes."""
    out = bytearray(b"\0\0\0\0TFL3")

    def level() -> int:
        out.extend(b"\0" * (-len(out) % 4))
        return len(out)

    def point(slot: int, value: object) -> None:
        at = table(value) if isinstance(value, dict) else run(value)
        struct.pack_into("<I", out, slot, at - slot)

    def table(fields: dict) -> int:
        slots = max(fields, default=-1) + 1
        index = level()
        out.extend(struct.pack("<HH", 4 + 2 * slots, 4 + 4 * len(fields)))
        places = {number: 4 + 4 * i for i, number in enumerate(fields)}
        for number in range(slots):
            out.extend(struct.pack("<H", places.get(number, 0)))
        at = level()
        out.extend(struct.pack("<i", at - index) + b"\0" * 4 * len(fields))
        for number, value in fields.items():
            if isinstance(value, int):
                struct.pack_into("<i", out, at + places[number], value)
            else:
                point(at + places[number], value)
        return at

    def run(value: object) -> int:
        at = level()
        if isinstance(value, (str, bytes)):
            raw = value.encode() if isinstance(value, str) else value
            out.extend(struct.pack("<I", len(raw)) + raw)
        elif value and isinstance(value[0], dict):  # type: ignore[index]
            out.extend(struct.pack("<I", len(value)) + b"\0" * 4 * len(value))  # type: ignore[arg-type]
            for i, one in enumerate(value):  # type: ignore[arg-type]
                point(at + 4 + 4 * i, one)
        else:
            out.extend(struct.pack(f"<I{len(value)}i", len(value), *value))  # type: ignore[arg-type,misc]
        return at

    struct.pack_into("<I", out, 0, table(root))
    return bytes(out)


class Net:
    """A .tflite file put together step by step. Every method answers with the number of the tensor it made."""

    def __init__(self) -> None:
        self.tensors: list[dict] = []
        self.buffers: list[dict] = [{}]
        self.kinds: list[int] = []
        self.steps: list[dict] = []

    def tensor(self, shape: list[int], name: str = "", kind: int = tflite_onnx.FLOAT32, raw: bytes = b"") -> int:
        if raw:
            self.buffers.append({0: raw})
        self.tensors.append({0: shape, 1: kind, 2: len(self.buffers) - 1 if raw else 0, 3: name or f"tensor {len(self.tensors)}"})
        return len(self.tensors) - 1

    def step(self, kind: "str | int", inputs: list[int], shape: list[int], options: "dict | None" = None, name: str = "") -> int:
        number = NUMBER[kind] if isinstance(kind, str) else kind
        if number not in self.kinds:
            self.kinds.append(number)
        output = self.tensor(shape, name)
        step = {0: self.kinds.index(number), 1: inputs, 2: [output]}
        if options is not None:
            step[4] = options
        self.steps.append(step)
        return output

    def half(self, shape: list[int], values: list[float]) -> int:
        """A weight, as the real file holds its own: 16-bit floats, and a DEQUANTIZE that makes them 32."""
        raw = struct.pack(f"<{len(values)}e", *values)
        return self.step("DEQUANTIZE", [self.tensor(shape, kind=tflite_onnx.FLOAT16, raw=raw)], shape)

    def whole(self, shape: list[int], values: list[int]) -> int:
        return self.tensor(shape, kind=tflite_onnx.INT32, raw=struct.pack(f"<{len(values)}i", *values))

    def model(self, given: int, answers: list[int], networks: int = 1) -> dict:
        network = {0: self.tensors, 1: [given], 2: answers, 3: self.steps}
        # The operator's number twice, as the converter writes it: a byte that stops at 127, and the whole one.
        kinds = [{0: min(number, 127), 3: number} for number in self.kinds]
        return {0: 3, 1: kinds, 2: [network] * networks, 4: self.buffers}

    def file(self, given: int, answers: list[int]) -> bytes:
        return flatbuffer(self.model(given, answers))


def counted(shape: list[int], seed: int) -> list[float]:
    """Numbers that 16 bits hold exactly, all over the place and the same every time."""
    total = 1
    for side in shape:
        total *= side
    return [((i * 7919 + seed * 104729) % 201 - 100) / 64 for i in range(total)]


W3X5, STEEP = [4, 3, 5, 3], {0: 0, 1: 1, 2: 2}
"""A convolution of 3 rows and 5 columns, that steps 2 down and 1 across."""


def nine() -> tuple[bytes, dict[str, list[float]]]:
    """Every operator the real file has, once at least, on a picture of 8 rows and 12 columns; and its weights.

    A kernel is written rows first, a step's options columns first: {0: 0 for SAME or 1 for VALID, 1: across, 2: down},
    and for a pool 3: columns, 4: rows.
    """
    net, weights = Net(), {}

    def weight(name: str, shape: list[int]) -> int:
        weights[name] = counted(shape, len(weights) + 1)
        return net.half(shape, weights[name])

    given = net.tensor([1, 8, 12, 3], "input")
    x = net.step("CONV_2D", [given, weight("a", W3X5), weight("a+", [4])], [1, 4, 12, 4], STEEP)
    kept = net.step("RELU", [x], [1, 4, 12, 4])
    x = net.step("DEPTHWISE_CONV_2D", [kept, weight("b", [1, 3, 3, 4]), weight("b+", [4])], [1, 4, 12, 4], {0: 0, 1: 1, 2: 1, 3: 1})
    x = net.step("CONV_2D", [x, weight("c", [4, 1, 1, 4]), weight("c+", [4])], [1, 4, 12, 4], {0: 1, 1: 1, 2: 1})
    x = net.step("ADD", [kept, x], [1, 4, 12, 4], {})
    x = net.step("MAX_POOL_2D", [x], [1, 3, 5, 4], {0: 1, 1: 2, 2: 1, 3: 3, 4: 2, 5: 0})
    x = net.step("PAD", [x, net.whole([4, 2], [0, 0, 1, 3, 4, 2, 0, 2])], [1, 7, 11, 6])
    x = net.step("MAX_POOL_2D", [x], [1, 4, 3, 6], {0: 0, 1: 4, 2: 2, 3: 5, 4: 2, 5: 0})
    x = net.step("RESIZE_BILINEAR", [x, net.whole([2], [8, 6])], [1, 8, 6, 6], {3: 1})
    x = net.step("DEPTHWISE_CONV_2D", [x, weight("d", [1, 5, 3, 6]), weight("d+", [6])], [1, 4, 2, 6], {0: 0, 1: 3, 2: 2, 3: 1})
    boxes = net.step("CONV_2D", [x, weight("e", [5, 2, 1, 6]), weight("e+", [5])], [1, 3, 2, 5], {0: 1, 1: 1, 2: 1})
    scores = net.step("CONV_2D", [x, weight("f", [1, 2, 1, 6]), weight("f+", [1])], [1, 3, 2, 1], {0: 1, 1: 1, 2: 1})
    boxes = net.step("RESHAPE", [boxes], [1, 6, 5], {}, "boxes")
    scores = net.step("RESHAPE", [scores], [1, 6, 1], {}, "scores")
    return net.file(given, [boxes, scores]), weights


NINE_SHA256 = "4c575b7ec96b7a44d3638c1f5caeeb701ce591207056d1c59a71fcedad4c3b93"
"""The ONNX bytes made of ``nine()``: the same on Python 3.11, 3.12 and 3.14 on the Mac. CI asks it of Windows."""


class TheSameBytes(unittest.TestCase):
    def test_every_computer_makes_the_same_model(self) -> None:
        file, _weights = nine()
        self.assertEqual(hashlib.sha256(onnx_from_tflite(file)).hexdigest(), NINE_SHA256)

    def test_the_hand_made_file_has_the_nine_and_no_other(self) -> None:
        file, _weights = nine()
        model = tflite_onnx.Table(file, struct.unpack_from("<I", file)[0])
        self.assertEqual(
            {tflite_onnx.BUILTIN[code.value(3)] for code in model.tables(1)},
            {"DEQUANTIZE", "CONV_2D", "RELU", "DEPTHWISE_CONV_2D", "ADD", "PAD", "MAX_POOL_2D", "RESIZE_BILINEAR", "RESHAPE"},
        )


class Refused(unittest.TestCase):
    """What the real file does not have is refused by its name: passed over, it would only make the boxes a little wrong."""

    def one(self, kind: "str | int", options: "dict | None" = None, more: "list | None" = None, shape: "list[int] | None" = None) -> str:
        """The refusal of a file whose one step is ``kind``, on a picture of 4x4x2."""
        net = Net()
        given = net.tensor([1, 4, 4, 2], "input")
        extra = [make(net) for make in more or []]
        answer = net.step(kind, [given, *extra], shape or [1, 4, 4, 2], options, "answer")
        return self.refusal(net.file(given, [answer]))

    def refusal(self, file: bytes) -> str:
        with self.assertRaises(ValueError) as caught:
            onnx_from_tflite(file)
        message = str(caught.exception)
        self.assertTrue(message.startswith("the face finder's file could not be read: "), message)
        return message

    def test_an_operator_it_does_not_know(self) -> None:
        self.assertIn("it uses SOFTMAX, which this reader does not know", self.one("SOFTMAX", {}))
        self.assertIn("it uses RELU6,", self.one("RELU6"))
        self.assertIn("it uses CUSTOM,", self.one("CUSTOM"))
        # Past the last name it has, by the number, which is over what the older one-byte field can hold.
        self.assertIn("it uses operator 150,", self.one(150))

    def test_an_option_it_does_not_translate(self) -> None:
        def weights(*shape: int):  # type: ignore[no-untyped-def]
            return [lambda net: net.half(list(shape), counted(list(shape), 1)), lambda net: net.half([2], [0.0, 0.0])]

        plain = {0: 1, 1: 1, 2: 1}
        for options in ({**plain, 3: 1}, {**plain, 4: 2}, {**plain, 5: 2}):
            self.assertIn("CONV_2D with an activation of its own, or with gaps", self.one("CONV_2D", options, weights(2, 1, 1, 2)))
        for options in ({**plain, 3: 1, 4: 3}, {**plain, 3: 1, 5: 2}, {**plain, 3: 1, 6: 2}):
            self.assertIn("DEPTHWISE_CONV_2D with an activation", self.one("DEPTHWISE_CONV_2D", options, weights(1, 1, 1, 2)))
        self.assertIn("makes more channels", self.one("DEPTHWISE_CONV_2D", {**plain, 3: 2}, weights(1, 1, 1, 2)))
        self.assertIn("makes more channels", self.one("DEPTHWISE_CONV_2D", {**plain, 3: 1}, weights(2, 1, 1, 2)))
        self.assertIn("MAX_POOL_2D with an activation", self.one("MAX_POOL_2D", {0: 0, 1: 1, 2: 1, 3: 1, 4: 1, 5: 1}))
        self.assertIn("ADD with an activation", self.one("ADD", {0: 1}, [lambda net: net.tensor([1, 4, 4, 2])]))
        self.assertIn("ADD of two different shapes", self.one("ADD", {}, [lambda net: net.tensor([1, 1, 1, 2])]))
        size = [lambda net: net.whole([2], [8, 8])]
        for options in ({}, {2: 1}, {2: 1, 3: 1}):
            self.assertIn("RESIZE_BILINEAR that does not count from the pixels' centres", self.one("RESIZE_BILINEAR", options, size, [1, 8, 8, 2]))

    def test_a_weight_or_a_size_that_is_not_a_constant_of_the_file(self) -> None:
        picture = [lambda net: net.tensor([2, 1, 1, 2]), lambda net: net.tensor([2])]
        self.assertIn("not one of the file's 16-bit constants", self.one("CONV_2D", {0: 1, 1: 1, 2: 1}, picture))
        self.assertIn("not one of the file's whole-number constants", self.one("PAD", None, [lambda net: net.tensor([4, 2])]))
        short = [lambda net: net.half([2, 1, 1, 2], [0.5] * 3), lambda net: net.half([2], [0.0, 0.0])]
        self.assertIn("a weight whose numbers do not fill its shape", self.one("CONV_2D", {0: 1, 1: 1, 2: 1}, short))
        self.assertIn("DEQUANTIZE of something other than a 16-bit float constant", self.one("DEQUANTIZE"))

    def test_a_constant_of_another_kind(self) -> None:
        # Eight-bit numbers, and pairs that are floats: their bytes would be read as something.
        net = Net()
        given = net.tensor([1, 4, 4, 2], "input")
        net.step("DEQUANTIZE", [net.tensor([4], kind=9, raw=b"\1\2\3\4")], [4])
        self.assertIn("DEQUANTIZE of something other than a 16-bit float constant", self.refusal(net.file(given, [given])))
        pairs = [lambda net: net.tensor([4, 2], raw=struct.pack("<8f", *[0.0] * 8))]
        self.assertIn("not one of the file's whole-number constants", self.one("PAD", None, pairs))

    def relu(self) -> "tuple[Net, int, int]":
        net = Net()
        given = net.tensor([1, 4, 4, 2], "input")
        return net, given, net.step("RELU", [given], [1, 4, 4, 2], None, "answer")

    def test_a_step_with_two_answers(self) -> None:
        net, given, answer = self.relu()
        net.steps[0][2] = [answer, net.tensor([1, 4, 4, 2])]
        self.assertIn("RELU with 2 answers", self.refusal(net.file(given, [answer])))

    def test_a_place_that_is_not_in_the_file(self) -> None:
        # Python takes both without a word: a list cut at the file's end, and a place counted from it.
        net, given, answer = self.relu()
        file = net.file(given, [answer])
        long = bytearray(file)
        self.assertEqual(file.count(b"answer"), 1)
        struct.pack_into("<I", long, file.index(b"answer") - 4, len(file))
        self.assertIn("a list past the file's end", self.refusal(bytes(long)))
        # The options of a step, whose list of fields is before the file. Taken for a step without any, it would be passed.
        net.steps.append({0: net.kinds.index(NUMBER["RELU"]), 1: [answer], 2: [net.tensor([1, 4, 4, 2], "last")], 4: {0: 5}})
        file = net.file(given, [answer])
        self.assertTrue(onnx_from_tflite(file))
        model = tflite_onnx.Table(file, struct.unpack_from("<I", file)[0])
        (network,) = model.tables(2)
        options = list(network.tables(3))[1].table(4).at
        early = bytearray(file)
        struct.pack_into("<i", early, options, options + 8)
        self.assertIn("a place before the file's start", self.refusal(bytes(early)))

    def test_what_python_says_of_a_damaged_file_is_not_said(self) -> None:
        # Both are ValueErrors, as the reader's own refusals are.
        net, given, answer = self.relu()
        no_text = net.file(given, [answer]).replace(b"answer", b"answ\xba\xba")
        model = net.model(given, [answer])
        model[2][0][1] = [given, given]
        for file in (no_text, flatbuffer(model)):
            self.assertEqual(self.refusal(file), "the face finder's file could not be read: it is damaged")

    def test_another_kind_of_file(self) -> None:
        for data in (b"", b"TFL3", b"<html>not found</html>" * 9, b"\x08\x08\x12\x07pytorch" * 9):
            with self.assertRaises(ValueError) as caught:
                onnx_from_tflite(data)
            self.assertIn("the face finder's file could not be read: ", str(caught.exception))
        net = Net()
        given = net.tensor([1, 4, 4, 2], "input")
        answer = net.step("RELU", [given], [1, 4, 4, 2], None, "answer")
        self.assertTrue(onnx_from_tflite(net.file(given, [answer])))
        with self.assertRaisesRegex(ValueError, "2 networks in it, where one belongs"):
            onnx_from_tflite(flatbuffer(net.model(given, [answer], networks=2)))

    def test_a_damaged_file_is_a_sentence_and_never_another_error(self) -> None:
        # Cut short at any place, and with bytes changed in it: read, or refused in words. A trace of Python's own, or a
        # list of four thousand million taken at its word, is neither.
        file, _weights = nine()
        chance = random.Random(3)
        damaged = [file[:at] for at in range(0, len(file), 97)]
        for _ in range(400):
            hurt = bytearray(file)
            for _ in range(3):
                hurt[chance.randrange(8, len(hurt))] = chance.randrange(256)
            damaged.append(bytes(hurt))
        refused = 0
        for data in damaged:
            try:
                onnx_from_tflite(data)
            except ValueError as exc:
                own = isinstance(exc.__cause__, tflite_onnx.Refusal)
                said = str(exc.__cause__) if own else "it is damaged"
                self.assertEqual(str(exc), f"the face finder's file could not be read: {said}")
                refused += 1
        self.assertGreater(refused, len(damaged) // 3)


# ------------------------------------------------- the answers, in numpy


def around(size: int, side: int, stride: int) -> tuple[int, int]:
    """TensorFlow's SAME padding, from its documentation: enough for ceil(size / stride) answers, the odd one after."""
    total = max((-(-size // stride) - 1) * stride + side - size, 0)
    return total // 2, total - total // 2


class TheSameAnswers(unittest.TestCase):
    """The model made of the hand-made file, run by onnxruntime, against its steps written out with the channels last."""

    def setUp(self) -> None:
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy is not installed")

    def windows(self, picture, rows: int, columns: int, down: int, across: int, same: bool = True, beyond: float = 0.0):  # type: ignore[no-untyped-def]
        """(rows, columns, kernel rows, kernel columns, channels) of a picture, padded as SAME pads it or, VALID, not at all."""
        import numpy as np

        if same:
            edges = around(picture.shape[0], rows, down), around(picture.shape[1], columns, across), (0, 0)
            picture = np.pad(picture, edges, constant_values=beyond)
        seen = np.lib.stride_tricks.sliding_window_view(picture, (rows, columns), axis=(0, 1))[::down, ::across]
        return seen.transpose(0, 1, 3, 4, 2)

    def expected(self, picture, weights):  # type: ignore[no-untyped-def]
        import numpy as np

        def of(name: str, *shape: int):  # type: ignore[no-untyped-def]
            return np.array(weights[name]).reshape(shape), np.array(weights[name + "+"])

        kernel, bias = of("a", 4, 3, 5, 3)
        x = np.einsum("yxrcd,ordc->yxo", self.windows(picture, 3, 5, 2, 1), kernel.transpose(0, 1, 3, 2)) + bias
        kept = np.maximum(x, 0)
        kernel, bias = of("b", 3, 3, 4)
        x = (self.windows(kept, 3, 3, 1, 1) * kernel).sum(axis=(2, 3)) + bias
        kernel, bias = of("c", 4, 4)
        x = kept + x @ kernel.T + bias
        x = self.windows(x, 2, 3, 1, 2, same=False).max(axis=(2, 3))
        x = np.pad(x, ((1, 3), (4, 2), (0, 2)))
        x = self.windows(x, 2, 5, 2, 4, beyond=-np.inf).max(axis=(2, 3))
        # Each new pixel's centre in the old picture, held inside it.
        for axis, (old, new) in enumerate(((4, 8), (3, 6))):
            at = np.clip((np.arange(new) + 0.5) * old / new - 0.5, 0, old - 1)
            first = np.minimum(at.astype(int), old - 2)
            share = (at - first).reshape([-1 if a == axis else 1 for a in range(3)])
            x = np.take(x, first, axis) * (1 - share) + np.take(x, first + 1, axis) * share
        kernel, bias = of("d", 5, 3, 6)
        x = (self.windows(x, 5, 3, 2, 3) * kernel).sum(axis=(2, 3)) + bias
        two = self.windows(x, 2, 1, 1, 1, same=False)
        kernel, bias = of("e", 5, 2, 1, 6)
        boxes = np.einsum("yxrcd,orcd->yxo", two, kernel) + bias
        kernel, bias = of("f", 1, 2, 1, 6)
        scores = np.einsum("yxrcd,orcd->yxo", two, kernel) + bias
        return boxes.reshape(1, 6, 5), scores.reshape(1, 6, 1)

    def test_every_step_answers_as_tensorflow_lite_says_it_does(self) -> None:
        import numpy as np

        from forge_sidecar import quiet_ort

        file, weights = nine()
        ort = quiet_ort.load()
        session = ort.InferenceSession(onnx_from_tflite(file), providers=["CPUExecutionProvider"])
        self.assertEqual([(i.name, i.shape) for i in session.get_inputs()], [("input", [1, 8, 12, 3])])
        self.assertEqual([(o.name, o.shape) for o in session.get_outputs()], [("boxes", [1, 6, 5]), ("scores", [1, 6, 1])])
        picture = np.random.default_rng(5).uniform(-1, 1, (1, 8, 12, 3)).astype(np.float32)
        boxes, scores = session.run(["boxes", "scores"], {"input": picture})
        wanted_boxes, wanted_scores = self.expected(picture[0].astype(np.float64), weights)
        self.assertGreater(np.abs(wanted_boxes).max(), 1, "the answers are all about nothing, so this proves nothing")
        scale = np.abs(wanted_boxes).max()
        # 32-bit sums, which one processor rounds a little otherwise than another.
        np.testing.assert_allclose(boxes / scale, wanted_boxes / scale, atol=1e-5)
        np.testing.assert_allclose(scores / np.abs(wanted_scores).max(), wanted_scores / np.abs(wanted_scores).max(), atol=1e-5)


if __name__ == "__main__":
    unittest.main()
