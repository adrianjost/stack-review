#!/bin/sh
# Builds the app and puts it in /Applications, for trying local changes without a release.
set -e
cd "$(dirname "$0")/.."
sh scripts/build-app.sh
# the app quits cleanly on SIGTERM and stops its server
pkill -x "Stack Review" && sleep 1 || true
rm -rf "/Applications/Stack Review.app"
ditto "build/Stack Review.app" "/Applications/Stack Review.app"
open "/Applications/Stack Review.app"
echo "Installed and opened /Applications/Stack Review.app"
