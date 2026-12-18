#!/bin/bash
# Removes Freefall from this Mac. Your AI CLIs and Homebrew packages are left alone.
pkill -f "/Applications/Freefall.app/Contents/MacOS/Freefall" 2>/dev/null
rm -rf /Applications/Freefall.app "$HOME/Library/Application Support/Freefall" "$HOME/Library/Logs/Freefall.log"
read -r -p "Also delete the offline voice model in ~/.freefall (~150 MB)? [y/N] " a
[[ "$a" =~ ^[Yy] ]] && rm -rf "$HOME/.freefall"
echo "Freefall removed. You can also remove it from System Settings › Privacy & Security › Accessibility and Screen Recording."
