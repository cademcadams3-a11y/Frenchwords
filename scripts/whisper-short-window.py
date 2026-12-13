"""Whisper test copy: let Whisper's encoder take a short window instead of always 30 s.

Whisper adds a fixed table of 1500 positions to the encoder's input, so the stock model only
accepts a full 30 s window, which is most of the work for a 1 s answer. This slices that table to
the input's length (the same idea as whisper.cpp's audio_ctx), so the app can pass ~3 s instead:
about 10x faster. Usage: whisper-short-window.py <encoder.onnx in> <encoder.onnx out>
"""
import sys, onnx
from onnx import helper, TensorProto
src, dst = sys.argv[1], sys.argv[2]
m = onnx.load(src)
g = m.graph
add = next(n for n in g.node if n.op_type == 'Add' and 'embed_positions.weight' in n.input)
if 'pos_slice' in {n.name for n in g.node}:
    sys.exit('already sliced')
x, pos = [i for i in add.input if i != 'embed_positions.weight'][0], 'embed_positions.weight'
nodes = [
    helper.make_node('Shape', [x], ['pos_shape'], name='pos_shape'),
    helper.make_node('Gather', ['pos_shape', 'pos_one'], ['pos_len'], name='pos_len', axis=0),
    helper.make_node('Slice', [pos, 'pos_zero', 'pos_len', 'pos_zero'], ['pos_sliced'], name='pos_slice'),
]
g.initializer.extend([
    helper.make_tensor('pos_one', TensorProto.INT64, [1], [1]),
    helper.make_tensor('pos_zero', TensorProto.INT64, [1], [0]),
])
i = list(g.node).index(add)
for k, n in enumerate(nodes): g.node.insert(i + k, n)
add.input[1] = 'pos_sliced'
onnx.checker.check_model(m)
onnx.save(m, dst)
print('saved', dst)
