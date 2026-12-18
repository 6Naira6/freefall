#!/bin/bash
# Builds dist/Freefall.app: a copy of Electron with this app inside, so macOS permissions
# (Accessibility, Screen Recording, Microphone) are granted to "Freefall" itself.
set -e
cd "$(dirname "$0")/.."
[ -x native/freefall-input ] || npm run build-native
rm -rf dist && mkdir dist
cp -R node_modules/electron/dist/Electron.app dist/Freefall.app
APP=dist/Freefall.app
RES="$APP/Contents/Resources/app"
mkdir -p "$RES"
# The bundle only holds a tiny launcher that loads the code from this project folder
# (two levels up from the .app). Code changes then don't alter the signed bundle,
# so macOS keeps the permissions you granted.
cat > "$RES/package.json" <<'JSON'
{ "name": "freefall", "productName": "Freefall", "main": "launcher.js" }
JSON
cat > "$RES/launcher.js" <<'JS'
const path = require('path');
const fs = require('fs');
const project = path.resolve(process.resourcesPath, '..', '..', '..', '..');
const main = path.join(project, 'src', 'main.js');
if (!fs.existsSync(main)) {
  const { app, dialog } = require('electron');
  app.whenReady().then(() => { dialog.showErrorBox('Freefall', `Can't find the Freefall project next to the app (looked in ${project}). Keep Freefall.app inside the project's dist folder.`); app.quit(); });
} else {
  require(main);
}
JS
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/Freefall"
PL="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleExecutable Freefall" "$PL"
/usr/libexec/PlistBuddy -c "Set :CFBundleName Freefall" "$PL"
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName Freefall" "$PL" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string Freefall" "$PL"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.freefall.app" "$PL"
/usr/libexec/PlistBuddy -c "Set :NSMicrophoneUsageDescription 'Freefall listens when you hold the mic button so you can speak commands.'" "$PL" 2>/dev/null || \
  /usr/libexec/PlistBuddy -c "Add :NSMicrophoneUsageDescription string 'Freefall listens when you hold the mic button so you can speak commands.'" "$PL"
/usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$PL" 2>/dev/null || /usr/libexec/PlistBuddy -c "Set :LSUIElement true" "$PL"
codesign --force --deep --sign - "$APP" 2>&1 | grep -v "replacing existing signature" || true
echo "Built $APP"
