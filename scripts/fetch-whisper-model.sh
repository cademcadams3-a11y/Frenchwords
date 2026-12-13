#!/bin/sh
# Voice answers: fetch OpenAI's Whisper "base" model (MIT licence), converted to ONNX by
# Hugging Face, plus the ONNX runtime's WebAssembly, into voice-assets/whisper/ (not committed).
# The build copies them into the app, so it loads them from its own site. Runs before every
# build (npm run build); it only downloads what is missing.
set -e
cd "$(dirname "$0")/.."
REPO=onnx-community/whisper-base
REV=27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c # pinned commit
OUT=voice-assets/whisper
# Its own folder name: phones that cached the stock model must not reuse it.
DIR=$OUT/models/local/whisper-base-short
mkdir -p "$DIR/onnx" "$OUT/ort"
for f in config.json generation_config.json preprocessor_config.json tokenizer.json tokenizer_config.json \
  onnx/encoder_model_quantized.onnx onnx/decoder_model_merged_quantized.onnx; do
  [ -s "$DIR/$f" ] && continue
  echo "Fetching $f"
  curl -fL --progress-bar -o "$DIR/$f.part" "https://huggingface.co/$REPO/resolve/$REV/$f"
  mv "$DIR/$f.part" "$DIR/$f"
done
# Let the encoder take a short window (see whisper-short-window.py). Needs Python 3; the onnx
# package is installed into voice-assets/.venv, not system-wide.
ENC=$DIR/onnx/encoder_model_quantized.onnx
if [ ! -f voice-assets/encoder-short-window.done ]; then
  [ -x voice-assets/.venv/bin/python ] || python3 -m venv voice-assets/.venv
  voice-assets/.venv/bin/pip -q install onnx==1.23.2
  voice-assets/.venv/bin/python scripts/whisper-short-window.py "$ENC" "$ENC.tmp"
  mv "$ENC.tmp" "$ENC" && touch voice-assets/encoder-short-window.done
fi
# The plain (CPU) build of the ONNX runtime, from the installed npm package.
cp node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs "$OUT/ort/"
du -sh "$DIR" "$OUT/ort"
