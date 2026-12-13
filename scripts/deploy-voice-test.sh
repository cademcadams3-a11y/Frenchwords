#!/bin/sh
# Publish this branch as the voice-answer test copy at <site>/voice-test/, leaving the live app as it is.
# Usage: sh scripts/deploy-voice-test.sh
set -e
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin)
REV=$(git rev-parse --short HEAD)
NAME=$(git config user.name)
EMAIL=$(git config user.email)
sh scripts/fetch-voice-model.sh
npm test
rm -rf .deploy-voice && mkdir -p .deploy-voice
VITE_VARIANT=voicetest npx vite build --outDir .deploy-voice/build --emptyOutDir
# Start from what is live now, and replace only voice-test/.
git fetch -q "$REMOTE" gh-pages
mkdir .deploy-voice/site
git archive FETCH_HEAD | tar -x -C .deploy-voice/site
rm -rf .deploy-voice/site/voice-test
mv .deploy-voice/build .deploy-voice/site/voice-test
cd .deploy-voice/site
git init -q -b gh-pages
git add -A
git -c user.name="$NAME" -c user.email="$EMAIL" commit -q -m "Voice test copy $REV"
git push -q -f "$REMOTE" gh-pages
cd ../..
rm -rf .deploy-voice
echo "Published voice test copy $REV to gh-pages/voice-test/"
