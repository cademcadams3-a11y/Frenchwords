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
# The voice prototype's model may sit in public/voice/ locally: it is not part of the live app.
rm -rf dist/voice
touch dist/.nojekyll
# Keep the voice-answer test copy (published separately into voice-test/) if it is there.
if git fetch -q "$REMOTE" gh-pages 2>/dev/null && git cat-file -e FETCH_HEAD:voice-test 2>/dev/null; then
  git archive FETCH_HEAD voice-test | tar -x -C dist
  echo "Kept voice-test/"
fi
cd dist
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name="$NAME" -c user.email="$EMAIL" commit -q -m "Deploy $REV"
git push -q -f "$REMOTE" gh-pages
rm -rf .git
echo "Published $REV to gh-pages"
