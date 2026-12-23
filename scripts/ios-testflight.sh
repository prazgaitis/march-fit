#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$ROOT/apps/ios/MarchFit.xcodeproj"
PROJECT_YML="$ROOT/apps/ios/project.yml"
PBXPROJ="$PROJECT/project.pbxproj"
SCHEME="MarchFit"
TEAM_ID="${APPLE_TEAM_ID:-J8MZA8BZNS}"

BUMP=false
ARCHIVE_ONLY=false

for arg in "$@"; do
  case "$arg" in
    --) ;;
    --bump) BUMP=true ;;
    --archive-only) ARCHIVE_ONLY=true ;;
    -h|--help)
      echo "Usage: $0 [--bump] [--archive-only]"
      echo "  --bump          Increment CURRENT_PROJECT_VERSION in project.yml and project.pbxproj"
      echo "  --archive-only  Archive and verify without uploading to App Store Connect"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

CURRENT_BUILD="$(grep -m1 'CURRENT_PROJECT_VERSION = ' "$PBXPROJ" | sed -E 's/.*= ([0-9]+);/\1/')"
MARKETING_VERSION="$(grep -m1 'MARKETING_VERSION = ' "$PBXPROJ" | sed -E 's/.*= ([^;]+);/\1/')"

if [[ "$BUMP" == true ]]; then
  NEXT_BUILD=$((CURRENT_BUILD + 1))
  echo "Bumping build number: $CURRENT_BUILD -> $NEXT_BUILD (version $MARKETING_VERSION)"
  sed -i '' -E "s/CURRENT_PROJECT_VERSION: \"[0-9]+\"/CURRENT_PROJECT_VERSION: \"$NEXT_BUILD\"/" "$PROJECT_YML"
  sed -i '' -E "s/CURRENT_PROJECT_VERSION = [0-9]+;/CURRENT_PROJECT_VERSION = $NEXT_BUILD;/g" "$PBXPROJ"
  CURRENT_BUILD="$NEXT_BUILD"
fi

TMP_DIR="$(mktemp -d /tmp/marchfit-testflight.XXXXXX)"
trap 'rm -rf "$TMP_DIR"' EXIT

ARCHIVE="$TMP_DIR/MarchFit-${MARKETING_VERSION}-b${CURRENT_BUILD}.xcarchive"
EXPORT_DIR="$TMP_DIR/export"
EXPORT_PLIST="$TMP_DIR/ExportOptions.plist"

echo "Archiving MarchFit ${MARKETING_VERSION} (${CURRENT_BUILD})..."
xcodebuild -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates \
  archive

APP="$ARCHIVE/Products/Applications/MarchFit.app"
ACTUAL_VER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Info.plist")"
ACTUAL_BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP/Info.plist")"
echo "Archived MarchFit ${ACTUAL_VER} (${ACTUAL_BUILD})"

if [[ "$ARCHIVE_ONLY" == true ]]; then
  echo "Archive-only mode complete."
  exit 0
fi

cat > "$EXPORT_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>app-store-connect</string>
	<key>destination</key>
	<string>upload</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>teamID</key>
	<string>${TEAM_ID}</string>
	<key>uploadSymbols</key>
	<true/>
</dict>
</plist>
EOF

echo "Uploading MarchFit ${ACTUAL_VER} (${ACTUAL_BUILD}) to TestFlight..."
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportOptionsPlist "$EXPORT_PLIST" \
  -exportPath "$EXPORT_DIR" \
  -allowProvisioningUpdates

echo "Done! MarchFit ${ACTUAL_VER} (${ACTUAL_BUILD}) uploaded to TestFlight."
