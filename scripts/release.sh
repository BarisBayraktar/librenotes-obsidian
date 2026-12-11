#!/usr/bin/env bash
# LibreNotes for Obsidian
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Publishes a release to CodeFloe (remote "origin") and GitHub (remote "github"):
# pushes main and the version tag, then creates both releases with main.js, manifest.json and
# styles.css attached.
#
# Usage:  scripts/release.sh [version] [notes-file]
#   version     defaults to the version in manifest.json; the tag must already exist locally
#   notes-file  defaults to .git/RELEASE_NOTES_<version>.md
#
# Needs: gh (logged in), curl, jq, and a CodeFloe access token with repository read & write
# saved by git (git config credential.helper store, then one push to origin).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

TAG=${1:-$(jq -r .version manifest.json)}
NOTES=${2:-.git/RELEASE_NOTES_$TAG.md}
ASSETS=(main.js manifest.json styles.css)
REPO=BarisBayraktar/librenotes-obsidian

die() {
  echo "error: $*" >&2
  exit 1
}

# Pre-flight checks: nothing is pushed or published unless all pass
[ -f "$NOTES" ] || die "release notes not found: $NOTES"
git rev-parse -q --verify "refs/tags/$TAG" >/dev/null || die "tag $TAG does not exist (git tag -a $TAG)"
[ "$(jq -r .version manifest.json)" = "$TAG" ] || die "manifest.json version is not $TAG"
[ "$(jq -r .version package.json)" = "$TAG" ] || die "package.json version is not $TAG"
jq -e --arg v "$TAG" 'has($v)' versions.json >/dev/null || die "versions.json has no entry for $TAG"
for f in "${ASSETS[@]}"; do [ -f "$f" ] || die "missing release file $f (run npm run build)"; done
command -v gh >/dev/null || die "gh is not installed"
gh auth status >/dev/null 2>&1 || die "gh is not logged in (gh auth login)"

echo "== Pushing main and tag $TAG to CodeFloe (origin) and GitHub"
git push origin main "refs/tags/$TAG"
git push github main "refs/tags/$TAG"

echo "== GitHub release"
gh release create "$TAG" "${ASSETS[@]}" --repo "$REPO" --title "$TAG" --notes-file "$NOTES" --verify-tag

echo "== CodeFloe release"
# The CodeFloe token saved by git's credential helper (never printed)
TOKEN=$(printf 'protocol=https\nhost=codefloe.com\n\n' | git credential fill | sed -n 's/^password=//p')
[ -n "$TOKEN" ] || die "no saved CodeFloe token; run 'git push origin main' once and enter it"
API="https://codefloe.com/api/v1/repos/$REPO"
BODY=$(jq -n --arg tag "$TAG" --rawfile notes "$NOTES" \
  '{tag_name: $tag, name: $tag, body: $notes, draft: false, prerelease: false}')
RELEASE_ID=$(curl -fsS -X POST "$API/releases" \
  -H "Authorization: token $TOKEN" -H "Content-Type: application/json" \
  --data "$BODY" | jq -r '.id')
for f in "${ASSETS[@]}"; do
  curl -fsS -X POST "$API/releases/$RELEASE_ID/assets?name=$f" \
    -H "Authorization: token $TOKEN" -F "attachment=@$f" >/dev/null
  echo "  attached $f"
done

echo "Done:"
echo "  https://codefloe.com/$REPO/releases/tag/$TAG"
echo "  https://github.com/$REPO/releases/tag/$TAG"
