#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$ROOT/apps/ios/MarchFit.xcodeproj"
SCHEME="MarchFit"
BUNDLE_ID="fit.march.ios"
DERIVED="${DERIVED_DATA_PATH:-/tmp/marchfit-device-build}"

export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

# Auto-detect the first connected physical iPhone
UDID="${IOS_DEVICE_UDID:-$(xcrun xctrace list devices 2>/dev/null | sed -n '/^== Devices ==/,/^== /p' | sed -nE 's/^.*iPhone.*\(([0-9A-Fa-f-]+)\)$/\1/p' | head -1)}"
CORE_ID="${IOS_COREDEVICE_ID:-$(xcrun devicectl list devices 2>/dev/null | awk '/iPhone.*available/{for(i=1;i<=NF;i++) if($i ~ /^[0-9A-Fa-f]{8}-/){print $i; exit}}')}"

if [[ -z "$UDID" || -z "$CORE_ID" ]]; then
  echo "No connected iPhone found. Unlock and connect your iPhone, or set IOS_DEVICE_UDID and IOS_COREDEVICE_ID." >&2
  exit 1
fi

echo "Building Debug for iPhone ($UDID)..."
xcodebuild -project "$PROJECT" \
  -scheme "$SCHEME" \
  -destination "id=${UDID}" \
  -configuration Debug \
  -derivedDataPath "$DERIVED" \
  -allowProvisioningUpdates \
  build

APP="$DERIVED/Build/Products/Debug-iphoneos/MarchFit.app"
echo "Installing on device ($CORE_ID)..."
xcrun devicectl device install app --device "$CORE_ID" "$APP"
echo "Launching $BUNDLE_ID..."
xcrun devicectl device process launch --device "$CORE_ID" "$BUNDLE_ID"
