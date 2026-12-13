#!/bin/sh
# Publish this branch's two voice-answer test copies, leaving the live app as it is:
#   <site>/voice-test/          Vosk engine
#   <site>/voice-test/whisper/  Whisper engine
# Usage: sh scripts/deploy-voice-test.sh
set -e
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin)
REV=$(git rev-parse --short HEAD)
NAME=$(git config user.name)
EMAIL=$(git config user.email)
sh scripts/fetch-voice-model.sh
sh scripts/fetch-whisper-model.sh
npm test
rm -rf .deploy-voice && mkdir -p .deploy-voice
VITE_VARIANT=voicetest npx vite build --outDir .deploy-voice/build --emptyOutDir
VITE_VARIANT=whispertest npx vite build --outDir .deploy-voice/build/whisper --emptyOutDir
rm -rf .deploy-voice/build/whisper/voice # the Vosk model, from public/: not needed by the Whisper copy
# Start from what is live now, and replace only voice-test/.
git fetch -q "$REMOTE" gh-pages
mkdir .deploy-voice/site
git archive FETCH_HEAD | tar -x -C .deploy-voice/site
rm -rf .deploy-voice/site/voice-test
mv .deploy-voice/build .deploy-voice/site/voice-test
cd .deploy-voice/site
git init -q -b gh-pages
git add -A
git -c user.name="$NAME" -c user.email="$EMAIL" commit -q -m "Voice test copies $REV"
git push -q -f "$REMOTE" gh-pages
cd ../..
rm -rf .deploy-voice
echo "Published voice test copies $REV to gh-pages/voice-test/ and voice-test/whisper/"
