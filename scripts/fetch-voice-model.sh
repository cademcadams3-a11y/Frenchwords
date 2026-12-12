#!/bin/sh
# Voice-answer prototype: fetch the small French Vosk model (Apache-2.0, alphacephei.com)
# and repack it as the .tar.gz that vosk-browser expects, into public/voice/.
# The file (~40 MB) is not committed to git; run this once before `npm run build`.
set -e
URL=https://alphacephei.com/vosk/models/vosk-model-small-fr-0.22.zip
SHA=cabf6180e177eb9b3a9a9d43a437bd5e549f3a7d09525e5d69a3fed787be12ad
NAME=vosk-model-small-fr-0.22
OUT=public/voice/$NAME.tar.gz
[ -f "$OUT" ] && { echo "Already have $OUT"; exit 0; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fL --progress-bar -o "$TMP/model.zip" "$URL"
echo "$SHA  $TMP/model.zip" | shasum -a 256 -c -
(cd "$TMP" && unzip -q model.zip)
mkdir -p public/voice
# COPYFILE_DISABLE keeps macOS metadata files out of the archive
COPYFILE_DISABLE=1 tar -czf "$OUT" -C "$TMP" "$NAME"
ls -lh "$OUT"
