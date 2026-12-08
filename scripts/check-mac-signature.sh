#!/usr/bin/env bash
# Checks a built Mac app the way docs/BETA.md R8 signs it, and that it starts:
#
#   bash scripts/check-mac-signature.sh <path/to/3dit.app> [expected Electron version]
#
# CI's package job runs it on the Mac leg right after `npm run pack:mac`
# (.github/workflows/ci.yml), because nothing about signing can be tried on
# the development Mac (an installer is never packed there: CLAUDE.md). Each
# failure prints a GitHub annotation, since a job's log needs admin rights to
# read and an annotation does not.
#
#   1. the signature verifies, deeply and strictly;
#   2. it is ad-hoc (`Signature=adhoc`), what `identity: '-'` makes;
#   3. the hardened runtime is on (`runtime` among codesign's flags);
#   4. the app and each helper app inside it hold each of
#      build/entitlements.mac.plist's four keys, set to true;
#   5. the signed binary starts, in node mode, and says its Electron version.
#      This is the part that proves the entitlements are ENOUGH: without
#      disable-library-validation dyld refuses Electron Framework under the
#      hardened runtime ("different Team IDs", measured 2026-12-08), and the
#      JIT keys are what V8 needs. NOT ON EVERY MACHINE: the macos-15 CI
#      runner started an app whose library validation was on (run
#      48184928230, 2026-12-08), so there this start proves less, and check 4
#      is what holds that key. It does not prove the window opens or the
#      microphone records: only a real download can (docs/CHECKLIST.md).
#
# tests/integration/macSignatureCheck.int.test.ts runs this script on a
# signed copy of Electron's own app, on macOS, and holds each check to fail
# when its condition is not met.
set -u

fail() {
  echo "::error::$1"
  exit 1
}

APP="${1:-}"
EXPECTED="${2:-}"
[ -n "$APP" ] || fail "check-mac-signature: no .app given."
[ -d "$APP" ] || fail "check-mac-signature: $APP is not a folder."

REQUIRED_ENTITLEMENTS=(
  com.apple.security.cs.allow-jit
  com.apple.security.cs.allow-unsigned-executable-memory
  com.apple.security.cs.disable-library-validation
  com.apple.security.device.audio-input
)

echo "checking $APP"

# 1. The signature, all of it.
if ! codesign --verify --deep --strict --verbose=2 "$APP" 2>&1; then
  fail "The Mac app's signature does not verify (codesign --verify --deep --strict)."
fi

# 2 and 3. What kind of signature, and the runtime flag.
INFO="$(codesign -dv --verbose=4 "$APP" 2>&1)" || fail "codesign -dv could not read the Mac app's signature."
echo "$INFO"
echo "$INFO" | grep -q '^Signature=adhoc$' || fail "The Mac app is not ad-hoc signed (no 'Signature=adhoc'); electron-builder.yml's mac.identity should be '-'."
echo "$INFO" | grep -Eq '^CodeDirectory .*flags=0x[0-9a-f]+\([^)]*runtime[^)]*\)' || fail "The Mac app is signed without the hardened runtime (no 'runtime' flag)."

# 4. The entitlements, each by name AND set to true, on the app and on each
#    helper inside it. electron-builder gives the helpers `entitlementsInherit`
#    (app-builder-lib/out/mac/MacTargetHelper.js getOptionsForFile), and it is
#    they that load Electron Framework and capture audio (Chromium's audio
#    service runs in a helper), so the app's own keys alone prove too little.
#    codesign prints the plist on one line (measured); the whitespace between
#    tags is taken out all the same, so a key followed by <true/> is matched
#    however it is laid out, and a key set to <false/> is not.
check_entitlements() {
  local code="$1" what="$2" raw ents key
  raw="$(codesign -d --entitlements - --xml "$code" 2>/dev/null)" || fail "codesign could not read the entitlements of $what."
  ents="$(printf '%s' "$raw" | tr -d '\n\r' | sed -E 's/>[[:space:]]+</></g')"
  for key in "${REQUIRED_ENTITLEMENTS[@]}"; do
    echo "$ents" | grep -qF "<key>$key</key><true/>" || fail "$what is signed without the entitlement $key set to true (build/entitlements.mac.plist)."
  done
}
check_entitlements "$APP" "The Mac app"
HELPERS=0
for helper in "$APP"/Contents/Frameworks/*.app; do
  [ -d "$helper" ] || continue
  check_entitlements "$helper" "The Mac app's helper $(basename "$helper")"
  HELPERS=$((HELPERS + 1))
done
[ "$HELPERS" -gt 0 ] || fail "The Mac app holds no helper apps in Contents/Frameworks."
echo "entitlements: all ${#REQUIRED_ENTITLEMENTS[@]} present and true, on the app and its $HELPERS helpers"

# 5. It starts. CFBundleExecutable names the binary, so a rename cannot break this.
EXE="$(plutil -extract CFBundleExecutable raw -o - "$APP/Contents/Info.plist" 2>/dev/null)" || fail "The Mac app's Info.plist has no CFBundleExecutable."
OUT="$(ELECTRON_RUN_AS_NODE=1 "$APP/Contents/MacOS/$EXE" -e 'console.log(process.versions.electron)' 2>&1)"
STATUS=$?
echo "started in node mode: exit $STATUS, said: $OUT"
[ "$STATUS" -eq 0 ] || fail "The signed Mac app did not start (exit $STATUS): $(echo "$OUT" | head -3 | tr '\n' ' ')"
if [ -n "$EXPECTED" ] && [ "$OUT" != "$EXPECTED" ]; then
  fail "The signed Mac app started but said '$OUT', not Electron $EXPECTED."
fi
[ -n "$OUT" ] || fail "The signed Mac app started but said nothing."

echo "the Mac app is ad-hoc signed with the hardened runtime and its four entitlements, and it starts (Electron $OUT)"
