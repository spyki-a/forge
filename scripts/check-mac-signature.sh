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
#   4. the app holds each of build/entitlements.mac.plist's four keys;
#   5. the signed binary starts, in node mode, and says its Electron version.
#      This is the part that proves the entitlements are ENOUGH: without
#      disable-library-validation dyld refuses Electron Framework under the
#      hardened runtime ("different Team IDs", measured 2026-12-08), and the
#      JIT keys are what V8 needs. It does not prove the window opens or the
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

# 4. The entitlements, each by name.
ENTITLEMENTS="$(codesign -d --entitlements - --xml "$APP" 2>/dev/null)" || fail "codesign could not read the Mac app's entitlements."
for key in "${REQUIRED_ENTITLEMENTS[@]}"; do
  echo "$ENTITLEMENTS" | grep -q "<key>$key</key>" || fail "The Mac app is signed without the entitlement $key (build/entitlements.mac.plist)."
done
echo "entitlements: all ${#REQUIRED_ENTITLEMENTS[@]} present"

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
