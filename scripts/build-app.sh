#!/bin/sh
# Builds build/Stack Review.app and build/Stack-Review.zip (the release asset the updater downloads).
set -eu
cd "$(dirname "$0")/.."

VERSION=$(node -p "require('./package.json').version")
APP="build/Stack Review.app"
rm -rf build
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/app"

node scripts/build.mjs

# shortcut: Apple silicon only, add an x86_64 slice and lipo if an Intel Mac needs it
swiftc -swift-version 5 -O -target arm64-apple-macos13 -o "$APP/Contents/MacOS/Stack Review" macos/main.swift
# stack names from Apple's on-device model need the macOS 26 SDK; without it, stacks keep the name "Stack"
swiftc -swift-version 5 -O -target arm64-apple-macos26 -o "$APP/Contents/MacOS/stack-namer" macos/stack-namer.swift || echo "Skipped stack-namer: needs the macOS 26 SDK"

if [ ! -f macos/AppIcon.icns ]; then
  ICONSET=build/AppIcon.iconset
  mkdir -p "$ICONSET"
  swift macos/make-icon.swift build/icon.png
  for s in 16 32 128 256 512; do
    sips -z $s $s build/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
    sips -z $((s * 2)) $((s * 2)) build/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$ICONSET" -o macos/AppIcon.icns
fi
cp macos/AppIcon.icns "$APP/Contents/Resources/"

sed "s/__VERSION__/$VERSION/g" macos/Info.plist > "$APP/Contents/Info.plist"
cp -R server dist package.json "$APP/Contents/Resources/app/"

# ad-hoc signature: enough for a locally installed app, and the updater verifies it before swapping
codesign --force --deep --sign - "$APP"
ditto -c -k --keepParent "$APP" build/Stack-Review.zip
echo "Built $APP ($VERSION)"
