#!/bin/sh
# Whisper test copy: fetch OpenAI's Whisper "base" model (MIT licence), converted to ONNX by
# Hugging Face, plus the ONNX runtime's WebAssembly, into voice-assets/whisper/ (not committed).
# The build copies them into the Whisper test copy only, so the app loads them from its own site.
set -e
cd "$(dirname "$0")/.."
REPO=onnx-community/whisper-base
REV=27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c # pinned commit
OUT=voice-assets/whisper
DIR=$OUT/models/$REPO
mkdir -p "$DIR/onnx" "$OUT/ort"
for f in config.json generation_config.json preprocessor_config.json tokenizer.json tokenizer_config.json \
  onnx/encoder_model_quantized.onnx onnx/decoder_model_merged_quantized.onnx; do
  [ -s "$DIR/$f" ] && continue
  echo "Fetching $f"
  curl -fL --progress-bar -o "$DIR/$f.part" "https://huggingface.co/$REPO/resolve/$REV/$f"
  mv "$DIR/$f.part" "$DIR/$f"
done
# The plain (CPU) build of the ONNX runtime, from the installed npm package.
cp node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs "$OUT/ort/"
du -sh "$OUT"
