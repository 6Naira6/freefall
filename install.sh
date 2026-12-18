#!/bin/bash
# Freefall installer — run from a clone of the repo:   ./install.sh
# Safe to re-run: it updates Freefall and keeps your macOS permissions.
set -e
cd "$(dirname "$0")"

bold() { printf "\033[1m%s\033[0m\n" "$1"; }
ok()   { printf "  \033[32m✓\033[0m %s\n" "$1"; }
warn() { printf "  \033[33m!\033[0m %s\n" "$1"; }
die()  { printf "\033[31m✗ %s\033[0m\n" "$1"; exit 1; }

bold "Installing Freefall"
[ "$(uname)" = "Darwin" ] || die "Freefall runs on macOS only."

# 1. Tools needed to build
if ! xcode-select -p >/dev/null 2>&1; then
  warn "Xcode Command Line Tools are needed (for the small Swift helper). Opening the installer…"
  xcode-select --install || true
  die "Finish installing the Command Line Tools, then run ./install.sh again."
fi
ok "Xcode Command Line Tools"

if ! command -v node >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then
    warn "Node.js not found — installing it with Homebrew…"
    brew install node
  else
    die "Node.js 20+ is required. Install it from https://nodejs.org (or install Homebrew, then run this again)."
  fi
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 20 ] || die "Node.js 20+ is required (you have $(node -v))."
ok "Node.js $(node -v)"

# 2. Build and install
bold "Building…"
npm install --no-audit --no-fund --loglevel=error
node scripts/ensure-electron.js >/dev/null
[ -x native/freefall-input ] || npm run build-native
ok "Built"
bash scripts/install.sh | sed 's/^/  /'
ok "Installed /Applications/Freefall.app"

# 3. AI tools
bold "AI tools (Freefall uses the ones you're signed into)"
found=0
for entry in "claude|Claude|https://docs.claude.com/claude-code" "codex|Codex|https://github.com/openai/codex" "agy|Antigravity|https://antigravity.google"; do
  IFS='|' read -r cmd name url <<<"$entry"
  if command -v "$cmd" >/dev/null 2>&1 || [ -x "$HOME/.local/bin/$cmd" ]; then ok "$name ($cmd)"; found=1
  else warn "$name not found. Install its CLI ($url) to use it, or add an API key in Settings"; fi
done
[ $found = 1 ] || warn "No AI CLI found. Install at least one, or add an API key in Freefall's Settings › Advanced."

# 4. Voice (optional)
bold "Voice"
if [ -f "$HOME/.freefall/ggml-base.en.bin" ] && command -v whisper-cli >/dev/null 2>&1; then
  ok "Offline voice is set up"
elif [ -t 0 ] && command -v brew >/dev/null 2>&1; then
  read -r -p "  Set up free offline voice input? Installs whisper-cpp + a ~150 MB model. [Y/n] " a
  if [[ ! "$a" =~ ^[Nn] ]]; then bash scripts/setup-voice.sh | sed 's/^/  /'; ok "Offline voice ready"; else warn "Skipped — you can run: npm run setup-voice"; fi
else
  warn "Skipped. Run 'npm run setup-voice' later (needs Homebrew), or add an OpenAI key in Settings."
fi

# 5. Launch
open /Applications/Freefall.app
bold "Done! Freefall is running (look for the orb in your menu bar)."
cat <<'EOF'

  First time only — macOS needs two permissions for Freefall:
    System Settings › Privacy & Security › Accessibility       → turn on Freefall
    System Settings › Privacy & Security › Screen Recording    → turn on Freefall
  Then quit Freefall from the menu bar orb and open it again.

  Use it:  ⌥Space show the bar · hold Right ⌥ and speak · ⌃Esc stop
EOF
