#!/bin/sh
# Build the app and publish dist/ to the gh-pages branch (GitHub Pages serves that branch).
# Usage: npm run deploy
set -e
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin)
REV=$(git rev-parse --short HEAD)
NAME=$(git config user.name)
EMAIL=$(git config user.email)
npm test
npm run build
touch dist/.nojekyll
# The retired test copies (voice-test/, voice-test/whisper/): phones that opened them still have
# their service workers. Serve a replacement that cleans up and sends them to the app.
for d in voice-test voice-test/whisper; do
  mkdir -p "dist/$d"
  cp scripts/retired-sw.js "dist/$d/sw.js"
  cp scripts/retired-page.html "dist/$d/index.html"
done
cd dist
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="$NAME" -c user.email="$EMAIL" commit -q -m "Deploy $REV"
git push -q -f "$REMOTE" gh-pages
rm -rf .git
echo "Published $REV to gh-pages"
