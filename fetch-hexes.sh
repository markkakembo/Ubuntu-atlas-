#!/bin/sh
# Downloads data/hexes.json, the 25 km hex grid, from the published Ubuntu Atlas build.
# Kept out of git for size; verified here so a truncated download cannot pass silently.
set -e
DEST="$(dirname "$0")/data/hexes.json"
URL="https://ba452ef6-3682-4199-a93c-84a001aa999a.frame.claudeusercontent.com/data/hexes.json"
WANT="037af88e61b35b95fbfee867e99e32ec455e0a3c6a3632db193d306483659b17"

echo "Fetching hex grid (~5.9 MB)..."
curl -fL --retry 3 -o "$DEST.part" "$URL"

if command -v sha256sum >/dev/null 2>&1; then GOT=$(sha256sum "$DEST.part" | cut -d' ' -f1)
elif command -v shasum   >/dev/null 2>&1; then GOT=$(shasum -a 256 "$DEST.part" | cut -d' ' -f1)
else GOT=""; fi

if [ -n "$GOT" ] && [ "$GOT" != "$WANT" ]; then
  rm -f "$DEST.part"
  echo "Checksum mismatch. Expected $WANT, got $GOT. Not installing." >&2
  exit 1
fi
mv "$DEST.part" "$DEST"
echo "Done: $DEST"
[ -z "$GOT" ] && echo "Note: no sha256 tool found, checksum not verified." >&2
exit 0
