"""The face finder's network, Google's TensorFlow Lite file, written again as an ONNX model in memory.

What a person downloads is ``blaze_face_full_range.tflite``, and the library that reads such a file, mediapipe, sends
usage reports to Google with no official way to stop it (blaze_face.py). onnxruntime is in every pack and is loaded
quiet, but it reads ONNX alone. So the file is read here and the same network is handed to it, the numbers as they are:
the person's file stays the one they have, and no other is made.

Read off that file, all 354 of its steps are nine operators: 178 DEQUANTIZE (its weights are 16-bit floats), 49 CONV_2D,
47 RELU, 40 DEPTHWISE_CONV_2D, 23 ADD, 8 PAD, 4 MAX_POOL_2D, 3 RESIZE_BILINEAR and 2 RESHAPE. Those nine are translated,
with the options that file sets, and anything else is refused by name: a step passed over, or an option taken for its
usual value, would answer with boxes that are only a little wrong.

TensorFlow Lite holds a picture as rows, columns, channels and onnxruntime wants the channels first, so the picture is
turned once on its way in and the two answers once on their way out, and every weight is laid out the other way here.

Standard library only, and the same bytes on every computer: tests/sidecar/test_tflite_onnx.py holds their sha256.
"""

from __future__ import annotations

import math
import struct
from typing import Any, Iterator, Sequence

BUILTIN = (
    "ADD AVERAGE_POOL_2D CONCATENATION CONV_2D DEPTHWISE_CONV_2D DEPTH_TO_SPACE DEQUANTIZE EMBEDDING_LOOKUP FLOOR "
    "FULLY_CONNECTED HASHTABLE_LOOKUP L2_NORMALIZATION L2_POOL_2D LOCAL_RESPONSE_NORMALIZATION LOGISTIC LSH_PROJECTION "
    "LSTM MAX_POOL_2D MUL RELU RELU_N1_TO_1 RELU6 RESHAPE RESIZE_BILINEAR RNN SOFTMAX SPACE_TO_DEPTH SVDF TANH "
    "CONCAT_EMBEDDINGS SKIP_GRAM CALL CUSTOM EMBEDDING_LOOKUP_SPARSE PAD"
).split()
"""TensorFlow Lite's operators by their number, as far as the last one the file uses; one past it is named by number."""

FLOAT32, FLOAT16, INT32 = 0, 1, 2
"""TensorFlow Lite's numbers for the three kinds of tensor in the file."""

SAME = 0
"""Its number for a padding that keeps the size; the other one, 1, is VALID: none."""

ONNX_FLOAT, ONNX_INT64 = 1, 7
IR_VERSION, OPSET = 8, 13
"""onnx 1.8's (December 2020): old enough for any onnxruntime a pack has had, and with everything used here."""


# ----------------------------------------------------------- the file read


class Refusal(ValueError):
    """One of this reader's own, in words. What Python says of a damaged file is a ValueError too
    (``'utf-8' codec can't decode byte …``, ``too many values to unpack``), and nobody is told that."""


class Table:
    """One table of a flatbuffer: its fields by their number in TensorFlow Lite's schema, version 3."""

    def __init__(self, data: bytes, at: int) -> None:
        self.data, self.at = data, at
        self._fields = at - self._read("i", at)
        self._size = self._read("H", self._fields)

    def _read(self, kind: str, at: int) -> Any:
        if at < 0:  # struct would count it from the end
            raise Refusal("a place before the file's start")
        return struct.unpack_from("<" + kind, self.data, at)[0]

    def _place(self, number: int) -> int | None:
        """Where the field is, or None for one left at its default."""
        slot = 4 + 2 * number
        offset = self._read("H", self._fields + slot) if slot < self._size else 0
        return self.at + offset if offset else None

    def has(self, number: int) -> bool:
        return self._place(number) is not None

    def value(self, number: int, kind: str = "i", default: int = 0) -> int:
        place = self._place(number)
        return default if place is None else self._read(kind, place)

    def table(self, number: int) -> "Table":
        place = self._place(number)
        if place is None:
            raise Refusal(f"field {number} is missing")
        return Table(self.data, place + self._read("I", place))

    def _vector(self, number: int) -> tuple[int, int]:
        """Where a list starts and how many are in it. A list that is not there has none."""
        place = self._place(number)
        if place is None:
            return 0, 0
        start = place + self._read("I", place)
        return start + 4, self._read("I", start)

    def tables(self, number: int) -> Iterator["Table"]:
        start, count = self._vector(number)
        for place in range(start, start + 4 * count, 4):
            yield Table(self.data, place + self._read("I", place))

    def ints(self, number: int) -> list[int]:
        start, count = self._vector(number)
        return list(struct.unpack_from(f"<{count}i", self.data, start))

    def bytes(self, number: int) -> bytes:
        start, count = self._vector(number)
        if start + count > len(self.data):
            raise Refusal("a list past the file's end")
        return self.data[start : start + count]


class Tensor:
    """One tensor of the network: a constant when the file holds numbers for it, else what a step answers."""

    def __init__(self, table: Table, buffers: Sequence[Table]) -> None:
        self.shape = table.ints(0)
        self.kind = table.value(1, "b")
        self.name = table.bytes(3).decode("utf-8")
        self.raw = buffers[table.value(2, "I")].bytes(0)


# ---------------------------------------------------------- the ONNX model


def _varint(number: int) -> bytes:
    out = bytearray()
    while number > 0x7F:
        out.append(number & 0x7F | 0x80)
        number >>= 7
    out.append(number)
    return bytes(out)


def _put(number: int, value: "int | str | bytes") -> bytes:
    """One field of a protobuf message: a number, or a length and its bytes."""
    if isinstance(value, int):
        return _varint(number << 3) + _varint(value)
    raw = value.encode("utf-8") if isinstance(value, str) else value
    return _varint(number << 3 | 2) + _varint(len(raw)) + raw


def _attribute(name: str, value: "int | str | float | list[int]") -> bytes:
    if isinstance(value, float):
        return _put(1, name) + _varint(2 << 3 | 5) + struct.pack("<f", value) + _put(20, 1)
    if isinstance(value, int):
        return _put(1, name) + _put(3, value) + _put(20, 2)
    if isinstance(value, str):
        return _put(1, name) + _put(4, value) + _put(20, 3)
    return _put(1, name) + b"".join(_put(8, one) for one in value) + _put(20, 7)


def _described(name: str, shape: Sequence[int]) -> bytes:
    """A 32-bit float tensor of this shape, as the graph's inputs and outputs are written down."""
    dims = b"".join(_put(1, _put(1, side)) for side in shape)
    return _put(1, name) + _put(2, _put(1, _put(1, ONNX_FLOAT) + _put(2, dims)))


# --------------------------------------------------------- the translation


def _sides(tensor: Tensor) -> tuple[int, int, int, int]:
    """(1, rows, columns, channels), refusing anything that is not one picture."""
    if len(tensor.shape) != 4:
        raise Refusal(f"a tensor of {len(tensor.shape)} sides where a picture belongs")
    return tuple(tensor.shape)  # type: ignore[return-value]


def _around(padding: int, sizes: Sequence[int], kernel: Sequence[int], strides: Sequence[int]) -> list[int]:
    """The padding in ONNX's order (top, left, bottom, right). TensorFlow puts the odd one at the bottom and the right."""
    totals = [
        max((-(-size // stride) - 1) * stride + side - size, 0) if padding == SAME else 0
        for size, side, stride in zip(sizes, kernel, strides, strict=True)
    ]
    return [total // 2 for total in totals] + [total - total // 2 for total in totals]


class _Translation:
    def __init__(self, tensors: Sequence[Tensor]) -> None:
        self.tensors = tensors
        self.nodes: list[bytes] = []
        self.constants: list[bytes] = []
        self.floats: dict[int, tuple[float, ...]] = {}
        """What DEQUANTIZE made of the 16-bit constants, by the number of the tensor it answers with."""

    # ---- what the steps are written with

    def node(self, kind: str, inputs: Sequence[str], output: str, **attributes: "int | str | list[int]") -> str:
        self.nodes.append(_put(1, b"".join(
            [_put(1, name) for name in inputs]
            + [_put(2, output), _put(4, kind)]
            + [_put(5, _attribute(name, value)) for name, value in attributes.items()]
        )))
        return output

    def constant(self, name: str, kind: int, shape: Sequence[int], raw: bytes) -> str:
        self.constants.append(_put(5, b"".join(_put(1, side) for side in shape) + _put(2, kind) + _put(8, name) + _put(9, raw)))
        return name

    def longs(self, name: str, values: Sequence[int]) -> str:
        return self.constant(name, ONNX_INT64, [len(values)], struct.pack(f"<{len(values)}q", *values))

    def weights(self, index: int, name: str, shape: Sequence[int], values: Sequence[float]) -> str:
        return self.constant(f"t{index}.{name}", ONNX_FLOAT, shape, struct.pack(f"<{len(values)}f", *values))

    def number(self, index: int) -> tuple[float, ...]:
        """A weight's numbers, in the file's own order."""
        if index not in self.floats:
            raise Refusal("a weight that is not one of the file's 16-bit constants")
        if len(self.floats[index]) != math.prod(self.tensors[index].shape):
            raise Refusal("a weight whose numbers do not fill its shape")
        return self.floats[index]

    def whole(self, index: int) -> list[int]:
        tensor = self.tensors[index]
        if tensor.kind != INT32 or not tensor.raw:
            raise Refusal("a size that is not one of the file's whole-number constants")
        return list(struct.unpack(f"<{len(tensor.raw) // 4}i", tensor.raw))

    # ---- the nine

    def dequantize(self, inputs: Sequence[int], output: int, _options: Table) -> None:
        tensor = self.tensors[inputs[0]]
        if tensor.kind != FLOAT16 or not tensor.raw:
            raise Refusal("DEQUANTIZE of something other than a 16-bit float constant")
        self.floats[output] = struct.unpack(f"<{len(tensor.raw) // 2}e", tensor.raw)

    def conv_2d(self, inputs: Sequence[int], output: int, options: Table) -> None:
        picture, weight, bias = inputs
        count, rows, columns, depth = _sides(self.tensors[weight])
        if options.value(3, "b") or options.value(4, default=1) != 1 or options.value(5, default=1) != 1:
            raise Refusal("CONV_2D with an activation of its own, or with gaps")
        values = self.number(weight)
        if rows * columns > 1:  # one number per channel is in the right order already
            each = rows * columns * depth
            values = [v for at in range(0, len(values), each) for channel in range(depth) for v in values[at + channel : at + each : depth]]
        self._convolve(picture, output, options, (count, depth, rows, columns), values, bias, 1, options.value(1), options.value(2))

    def depthwise_conv_2d(self, inputs: Sequence[int], output: int, options: Table) -> None:
        picture, weight, bias = inputs
        one, rows, columns, depth = _sides(self.tensors[weight])
        if one != 1 or options.value(3) != 1:
            raise Refusal("DEPTHWISE_CONV_2D that makes more channels than it is given")
        if options.value(4, "b") or options.value(5, default=1) != 1 or options.value(6, default=1) != 1:
            raise Refusal("DEPTHWISE_CONV_2D with an activation of its own, or with gaps")
        numbers = self.number(weight)
        values = [v for channel in range(depth) for v in numbers[channel::depth]]
        self._convolve(picture, output, options, (depth, 1, rows, columns), values, bias, depth, options.value(1), options.value(2))

    def _convolve(
        self, picture: int, output: int, options: Table, shape: tuple[int, int, int, int], values: Sequence[float],
        bias: int, group: int, across: int, down: int,
    ) -> None:
        kernel, strides = list(shape[2:]), [down, across]
        self.node(
            "Conv",
            [f"t{picture}", self.weights(output, "weight", shape, values), self.weights(output, "bias", shape[:1], self.number(bias))],
            f"t{output}",
            group=group, kernel_shape=kernel, strides=strides,
            pads=_around(options.value(0, "b"), _sides(self.tensors[picture])[1:3], kernel, strides),
        )

    def max_pool_2d(self, inputs: Sequence[int], output: int, options: Table) -> None:
        if options.value(5, "b"):
            raise Refusal("MAX_POOL_2D with an activation of its own")
        strides, kernel = [options.value(2), options.value(1)], [options.value(4), options.value(3)]
        self.node(
            "MaxPool", [f"t{inputs[0]}"], f"t{output}", kernel_shape=kernel, strides=strides,
            pads=_around(options.value(0, "b"), _sides(self.tensors[inputs[0]])[1:3], kernel, strides),
        )

    def relu(self, inputs: Sequence[int], output: int, _options: Table) -> None:
        self.node("Relu", [f"t{inputs[0]}"], f"t{output}")

    def add(self, inputs: Sequence[int], output: int, options: Table) -> None:
        if options.value(0, "b"):
            raise Refusal("ADD with an activation of its own")
        if self.tensors[inputs[0]].shape != self.tensors[inputs[1]].shape:
            raise Refusal("ADD of two different shapes")
        self.node("Add", [f"t{one}" for one in inputs], f"t{output}")

    def pad(self, inputs: Sequence[int], output: int, _options: Table) -> None:
        pairs = self.whole(inputs[1])
        order = (0, 3, 1, 2)
        pads = [pairs[2 * side] for side in order] + [pairs[2 * side + 1] for side in order]
        self.node("Pad", [f"t{inputs[0]}", self.longs(f"t{output}.pads", pads)], f"t{output}", mode="constant")

    def resize_bilinear(self, inputs: Sequence[int], output: int, options: Table) -> None:
        # Fields 2 and 3: the corners' centres on the corners, or, as this file has it, every pixel's centre at its half.
        if options.value(2, "b") or not options.value(3, "b"):
            raise Refusal("RESIZE_BILINEAR that does not count from the pixels' centres")
        rows, columns = self.whole(inputs[1])
        count, _rows, _columns, depth = _sides(self.tensors[inputs[0]])
        # Its second and third inputs are for other ways to say the size, left out by an empty name.
        self.node(
            "Resize", [f"t{inputs[0]}", "", "", self.longs(f"t{output}.sizes", [count, depth, rows, columns])], f"t{output}",
            mode="linear", coordinate_transformation_mode="half_pixel",
        )

    # ---- the five more the person finder uses

    def hard_swish(self, inputs: Sequence[int], output: int, _options: Table) -> None:
        self.node("HardSigmoid", [f"t{inputs[0]}"], f"t{output}.gate", alpha=1 / 6, beta=0.5)
        self.node("Mul", [f"t{inputs[0]}", f"t{output}.gate"], f"t{output}")

    def mul(self, inputs: Sequence[int], output: int, options: Table) -> None:
        if options.value(0, "b"):
            raise Refusal("MUL with an activation of its own")
        self.node("Mul", [f"t{one}" for one in inputs], f"t{output}")

    def logistic(self, inputs: Sequence[int], output: int, _options: Table) -> None:
        self.node("Sigmoid", [f"t{inputs[0]}"], f"t{output}")

    def average_pool_2d(self, inputs: Sequence[int], output: int, options: Table) -> None:
        whole = _sides(self.tensors[inputs[0]])[1:3]
        if options.value(5, "b") or (options.value(4), options.value(3)) != whole or _sides(self.tensors[output])[1:3] != (1, 1):
            raise Refusal("AVERAGE_POOL_2D over less than the whole picture")
        self.node("GlobalAveragePool", [f"t{inputs[0]}"], f"t{output}")

    def transpose_conv_bias(self, inputs: Sequence[int], output: int, _options: Table) -> None:
        # Google's own step, `Convolution2DTransposeBias`: its options are not a table but a C struct, and the file has one of them.
        picture, weight, bias = inputs
        one, rows, columns, depth = _sides(self.tensors[weight])
        before, after = _sides(self.tensors[picture]), _sides(self.tensors[output])
        if one != 1 or (rows, columns) != (2, 2) or after != (1, 2 * before[1], 2 * before[2], 1):
            raise Refusal("a custom step that does not double the picture")
        numbers = self.number(weight)
        self.node(
            "ConvTranspose",
            [f"t{picture}", self.weights(output, "weight", (depth, 1, rows, columns), [v for channel in range(depth) for v in numbers[channel::depth]]),
             self.weights(output, "bias", (1,), self.number(bias))],
            f"t{output}", kernel_shape=[rows, columns], strides=[2, 2],
        )

    def reshape(self, inputs: Sequence[int], output: int, _options: Table) -> None:
        # The numbers are listed in TensorFlow Lite's order, so the channels go last again before they are.
        self.node("Transpose", [f"t{inputs[0]}"], f"t{output}.turned", perm=[0, 2, 3, 1])
        self.node("Reshape", [f"t{output}.turned", self.longs(f"t{output}.shape", self.tensors[output].shape)], f"t{output}")


def _steps(model: Table, network: Table) -> Iterator[tuple[str, list[int], int, Table]]:
    """Each step in the file's order: its operator's name, the tensors it is given, the one it answers with, its options."""
    kinds = []
    for code in model.tables(1):
        # Two fields for the operator's number, the older one a single byte: the larger holds it.
        number = max(code.value(0, "b"), code.value(3))
        kind = BUILTIN[number] if number < len(BUILTIN) else "HARD_SWISH" if number == 117 else f"operator {number}"
        # A step somebody added to TensorFlow Lite's own goes by the name they gave it.
        kinds.append(code.bytes(1).decode("utf-8") if kind == "CUSTOM" and code.has(1) else kind)
    for step in network.tables(3):
        outputs = step.ints(2)
        kind = kinds[step.value(0, "I")]
        if len(outputs) != 1:
            raise Refusal(f"{kind} with {len(outputs)} answers")
        yield kind, step.ints(1), outputs[0], step.table(4) if step.has(4) else _NONE


_NONE = Table(struct.pack("<iHH", -4, 4, 4), 0)
"""A table with no field set: a step without options."""


def _translated(data: bytes) -> bytes:
    if data[4:8] != b"TFL3":
        raise Refusal("it is not a TensorFlow Lite file")
    model = Table(data, struct.unpack_from("<I", data)[0])
    networks = list(model.tables(2))
    if len(networks) != 1:
        raise Refusal(f"{len(networks)} networks in it, where one belongs")
    network = networks[0]
    buffers = list(model.tables(4))
    tensors = [Tensor(table, buffers) for table in network.tables(0)]
    work = _Translation(tensors)
    known = {
        "DEQUANTIZE": work.dequantize, "CONV_2D": work.conv_2d, "DEPTHWISE_CONV_2D": work.depthwise_conv_2d,
        "RELU": work.relu, "ADD": work.add, "PAD": work.pad, "MAX_POOL_2D": work.max_pool_2d,
        "RESIZE_BILINEAR": work.resize_bilinear, "RESHAPE": work.reshape,
        "HARD_SWISH": work.hard_swish, "MUL": work.mul, "LOGISTIC": work.logistic, "AVERAGE_POOL_2D": work.average_pool_2d,
        "Convolution2DTransposeBias": work.transpose_conv_bias,
    }
    (given,), answers = network.ints(1), network.ints(2)
    work.node("Transpose", [tensors[given].name], f"t{given}", perm=[0, 3, 1, 2])
    for kind, inputs, output, options in _steps(model, network):
        if kind not in known:
            raise Refusal(f"it uses {kind}, which this reader does not know")
        known[kind](inputs, output, options)
    for answer in answers:
        shape = tensors[answer].shape
        if len(shape) == 4:  # a picture is answered in the file's order
            work.node("Transpose", [f"t{answer}"], tensors[answer].name, perm=[0, 2, 3, 1])
        else:
            work.node("Identity", [f"t{answer}"], tensors[answer].name)
    graph = b"".join(
        work.nodes
        + [_put(2, "blaze_face")]
        + work.constants
        + [_put(11, _described(tensors[given].name, tensors[given].shape))]
        + [_put(12, _described(tensors[answer].name, tensors[answer].shape)) for answer in answers]
    )
    return _put(1, IR_VERSION) + _put(2, "3dit") + _put(7, graph) + _put(8, _put(1, "") + _put(2, OPSET))


def onnx_from_tflite(data: bytes, label: str = "the face finder") -> bytes:
    """The network in ``data``, a .tflite file's bytes, as an ONNX model's. Raises ValueError for one it cannot translate."""
    try:
        return _translated(data)
    except Refusal as exc:
        raise ValueError(f"{label}'s file could not be read: {exc}") from exc
    except (struct.error, ValueError, LookupError, ArithmeticError, MemoryError) as exc:
        raise ValueError(f"{label}'s file could not be read: it is damaged") from exc
