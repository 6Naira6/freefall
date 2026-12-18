#!/bin/bash
# Installs Freefall:
#   /Applications/Freefall.app                       a small signed launcher (built once)
#   ~/Library/Application Support/Freefall/code      the app's code (replaced on every install)
# Because updates only replace the code folder, the signed app never changes and macOS keeps
# its Accessibility / Screen Recording / Microphone permissions across updates.
# Pass --rebuild-app to rebuild the launcher too (you'll then need to re-grant permissions).
set -e
cd "$(dirname "$0")/.."
DEST=/Applications
LAUNCHER_VERSION=1
CODE="$HOME/Library/Application Support/Freefall/code"
APP_PATH="$DEST/Freefall.app"

npm run build-native >/dev/null

# 1. Code
STAGE=$(mktemp -d)
mkdir -p "$STAGE/native"
cp -R src renderer assets "$STAGE/"
cp native/freefall-input "$STAGE/native/"
cp package.json "$STAGE/"
mkdir -p "$(dirname "$CODE")"
rm -rf "$CODE.old"; [ -d "$CODE" ] && mv "$CODE" "$CODE.old"
mv "$STAGE" "$CODE"
rm -rf "$CODE.old"
echo "Updated code in $CODE"

# 2. Launcher app (only when missing or outdated)
CURRENT=$(cat "$APP_PATH/Contents/Resources/app/launcher-version" 2>/dev/null || echo none)
if [ "$1" = "--rebuild-app" ] || [ "$CURRENT" != "$LAUNCHER_VERSION" ]; then
  BUILD=$(mktemp -d)
  APP="$BUILD/Freefall.app"
  cp -R node_modules/electron/dist/Electron.app "$APP"
  RES="$APP/Contents/Resources"
  mkdir -p "$RES/app"
  echo "$LAUNCHER_VERSION" > "$RES/app/launcher-version"
  cat > "$RES/app/package.json" <<'JSON'
{ "name": "freefall", "productName": "Freefall", "main": "launcher.js" }
JSON
  cat > "$RES/app/launcher.js" <<'JS'
const path = require('path');
const fs = require('fs');
const os = require('os');
const main = path.join(os.homedir(), 'Library', 'Application Support', 'Freefall', 'code', 'src', 'main.js');
if (fs.existsSync(main)) {
  require(main);
} else {
  const { app, dialog } = require('electron');
  app.whenReady().then(() => {
    dialog.showErrorBox('Freefall', 'Freefall\'s code is missing. Run "npm run install-app" in the Freefall project to reinstall it.');
    app.quit();
  });
}
JS
  cp assets/Freefall.icns "$RES/electron.icns"
  mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/Freefall"
  PL="$APP/Contents/Info.plist"
  set_plist() { /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PL" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 ${3:-string} $2" "$PL"; }
  set_plist CFBundleExecutable Freefall
  set_plist CFBundleName Freefall
  set_plist CFBundleDisplayName Freefall
  set_plist CFBundleIdentifier com.freefall.app
  set_plist NSMicrophoneUsageDescription "'Freefall listens when you click the mic so you can speak commands.'"
  set_plist LSUIElement true bool
  codesign --force --deep --sign - "$APP" 2>&1 | grep -v "replacing existing signature" || true
  pkill -f "$APP_PATH/Contents/MacOS/Freefall" 2>/dev/null || true
  rm -rf "$APP_PATH"
  ditto "$APP" "$APP_PATH"
  rm -rf "$BUILD"
  touch "$APP_PATH"
  echo "Installed launcher $APP_PATH — grant it Accessibility and Screen Recording once."
else
  pkill -f "$APP_PATH/Contents/MacOS/Freefall" 2>/dev/null || true
  echo "Launcher unchanged — macOS permissions are kept."
fi
