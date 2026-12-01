#!/usr/bin/env bash
set -e

echo "=== BeatSnetcher USB Installer (macOS / Linux) ==="
echo "Ensure USB Debugging is enabled in Developer Options on your Android phone."
echo

if ! command -v adb >/dev/null 2>&1; then
  echo "ERROR: adb not found. Install Android Platform Tools or open the 'android/' folder in Android Studio."
  exit 1
fi

adb devices
echo

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$ROOT_DIR"
npm run android:sync

cd "$SCRIPT_DIR"
if [ -x "./gradlew" ]; then
  ./gradlew installDebug
elif command -v gradle >/dev/null 2>&1; then
  gradle installDebug
else
  echo "Open the 'android/' folder in Android Studio and click Run to install directly to your USB-connected phone."
  exit 1
fi

adb shell am start -n com.beatsnetcher.app/.MainActivity
echo "BeatSnetcher installed and launched on your Android phone!"
