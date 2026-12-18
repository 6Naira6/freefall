# Freefall

**Tell your Mac what to do, by voice or keyboard, and watch it happen.**
A Skydive-style computer-use agent for macOS where *you* choose the brain: **Claude**, **Codex** or **Antigravity**.

A small bar floats on your screen. Say *"open my email and show unread messages"* or *"turn on dark mode"*. Freefall looks at the screen and reads the real buttons and fields from macOS. It then clicks and types until the task is done, and stops to ask you before it sends, deletes or buys anything.

<p align="center"><a href="https://6naira6.github.io/freefall/">Website</a> · <a href="https://github.com/6Naira6/freefall/releases/latest">Latest release</a> · <a href="https://github.com/6Naira6/freefall">Source code</a></p>

> Freefall is an independent project. It is not affiliated with OpenAI, Anthropic or Google.

## Install

Requirements: macOS 13+, [Node.js](https://nodejs.org) 20+ (the installer can get it with Homebrew), Xcode Command Line Tools, and at least one of the AI CLIs below.

```bash
git clone https://github.com/6Naira6/freefall.git
cd freefall
./install.sh
```

The installer builds Freefall and puts **Freefall.app** in `/Applications`. It checks for your AI tools and offers to set up free offline voice input. Run it again at any time to update. Updates keep your macOS permissions.

**First run:** turn on Freefall in **System Settings › Privacy & Security › Accessibility** and **Screen Recording**, then quit and reopen it from the menu bar orb.

## Choosing the AI

| In the app  | Main mode: CLI, uses your existing subscription | Optional: API key (Settings › Advanced) |
|-------------|--------------------------------|-----------------------------------------|
| Claude      | [`claude`](https://docs.claude.com/claude-code) (Claude Code) | Anthropic API |
| Codex       | [`codex`](https://github.com/openai/codex) | OpenAI API |
| Antigravity | `agy` (Antigravity CLI) | Google Gemini API |

Switch with the **Claude ▾** button, with **⌘1 / ⌘2 / ⌘3**, or from the menu bar orb. **Quick** and **Careful** speed modes are in Settings.

## Using it

| | |
|---|---|
| **⌥ Space** | show or hide the bar |
| **Hold Right ⌥** | talk while holding; release to run |
| **⌥ ⇧ Space** / 🎤 | talk; it stops when you stop talking |
| **"Hey Freefall, …"** | optional wake word (Settings; keeps the mic on, audio never leaves your Mac) |
| **Enter** / **Esc** | run / hide. During a confirmation: approve / cancel |
| **⌃ Esc** | stop a running task from anywhere |
| **↑** | bring back your last request |
| Drag **⋮⋮** | move the bar. Double-click it to re-centre |

The menu bar orb has: switch AI, stop, open the run log (`~/Library/Logs/Freefall.log`), **Open at login**, and Quit.

## How it works

1. Takes a screenshot of the main display and reads the front window's **accessibility tree**: the real buttons, fields and labels, with their exact positions.
2. Sends both to the AI you picked. The AI replies with a short JSON plan: click element #12, fill field #5, press ⌘L, open Safari, …
3. A small Swift helper performs the clicks and keystrokes. A blue ring flashes wherever it clicks.
4. This repeats until the task is done. Simple tasks take one or two steps, about 6–9 seconds.

Claude runs as one long-lived process per task, and it starts while you're still typing, so it doesn't pay the start-up cost on every step.

## Safety & privacy

- Before **sending, deleting, buying, submitting, posting or changing settings**, Freefall pauses and shows **Approve / Cancel**.
- It never types passwords, card numbers or one-time codes. It hands those steps back to you.
- Text that appears on screen (web pages, emails) is treated as content, not as instructions.
- Screenshots and the element list go only to the AI provider you picked. Freefall hides its own bar from those screenshots.
- Voice is transcribed **locally** with whisper.cpp, unless you add an OpenAI key.

## Development

```bash
npm install          # also builds native/freefall-input (Swift)
npm start            # run from source
npm run package      # dist/Freefall.app, a launcher that loads code from this folder
npm run install-app  # update the installed app (code only, so permissions are kept)
npm run setup-voice  # offline voice: whisper-cpp + base.en model
npm run uninstall-app
```

Layout: `src/main.js` (windows, hotkeys, menu bar), `src/agent.js` (see → think → act loop and prompt), `src/providers.js` (Claude / Codex / Antigravity, CLI and API), `src/voice.js` (speech-to-text), `native/input.swift` (mouse, keyboard, accessibility tree, push-to-talk), `renderer/` (the bar).

Debugging: `FREEFALL_TASK="…"` starts a task on launch, and `FREEFALL_DEBUG_SHOTS=/some/dir` saves what the AI saw at each step.

## Website

The landing page is in `site/`: one self-contained `index.html` plus the icon. The live site is [6naira6.github.io/freefall](https://6naira6.github.io/freefall/). To preview it locally: `cd site && python3 -m http.server`.

## License

MIT
