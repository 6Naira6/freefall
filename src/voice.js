// Speech to text. Uses the OpenAI Whisper API if an OpenAI key is set,
// otherwise a local whisper.cpp install (run `npm run setup-voice` once).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run } = require('./providers');

const MODEL = path.join(os.homedir(), '.freefall', 'ggml-base.en.bin');
// Words the speech model should expect, so "Claude" isn't heard as "cloud".
const VOCAB = 'Hey Freefall. Claude, Codex, Antigravity, ChatGPT, Safari, Chrome, Mail, Outlook, Teams, Finder, Notes, Messages, Slack, Spotify, Zotero, Terminal.';

// Whisper writes non-speech as [BLANK_AUDIO], (music), *clicking* … — drop those.
function clean(text) {
  const t = String(text || '')
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /[a-z0-9]{2,}/i.test(t) ? t : '';
}

async function transcribe(buf, mime, settings, { local = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'freefall-voice-'));
  try {
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    const input = path.join(dir, `clip.${ext}`);
    fs.writeFileSync(input, Buffer.from(buf));

    if (settings.openaiKey && !local) {
      const form = new FormData();
      form.append('model', 'whisper-1');
      form.append('prompt', VOCAB);
      form.append('file', new Blob([fs.readFileSync(input)], { type: mime }), `clip.${ext}`);
      const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { authorization: `Bearer ${settings.openaiKey}` }, body: form,
      });
      if (!r.ok) throw new Error(`Whisper API error ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return clean((await r.json()).text);
    }

    if (!fs.existsSync(MODEL)) {
      if (local) throw new Error('The wake word needs local voice: run "npm run setup-voice" once.');
      throw new Error('Voice isn\'t set up yet. Run "npm run setup-voice" once (local, free), or add an OpenAI key in Settings. You can also press Fn twice to use macOS Dictation in the text box.');
    }
    const wav = path.join(dir, 'clip.wav');
    const conv = await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', input, '-ar', '16000', '-ac', '1', wav]);
    if (conv.code !== 0) throw new Error(`ffmpeg failed: ${conv.stderr.slice(0, 200)}`);
    const res = await run('whisper-cli', ['-m', MODEL, '-f', wav, '-nt', '-np', '-l', 'en', '-t', '8', '--prompt', VOCAB]);
    if (res.code !== 0) throw new Error(`whisper failed: ${res.stderr.slice(0, 200)}`);
    return clean(res.stdout);
  } finally {
    fs.rm(dir, { recursive: true, force: true }, () => {});
  }
}

module.exports = { transcribe };
