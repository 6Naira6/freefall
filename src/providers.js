// The three "brains". Each one gets a system prompt, a text prompt and a screenshot,
// and must return the raw text of the model's reply (which should contain one JSON object).
//
// Main mode  = "cli": uses the claude / codex / agy command-line tools you are already signed into.
// Optional   = "api": calls the Anthropic / OpenAI / Google APIs with your own API keys.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXTRA_PATH = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), '.npm-global/bin')];
const ENV = { ...process.env, PATH: [...EXTRA_PATH, process.env.PATH || '/usr/bin:/bin'].join(':') };

function run(cmd, args, { input, signal, timeoutMs = 180000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: ENV, cwd: cwd || os.tmpdir() });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${cmd} timed out`)); }, timeoutMs);
    const onAbort = () => { child.kill('SIGTERM'); reject(new Error('Stopped')); };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', d => (stdout += d));
    child.stderr.on('data', d => (stderr += d));
    child.on('error', err => {
      clearTimeout(timer);
      reject(err.code === 'ENOENT' ? new Error(`"${cmd}" is not installed or not on PATH`) : err);
    });
    child.on('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout, stderr });
    });
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}

const tail = s => (s || '').trim().split('\n').slice(-4).join(' | ').slice(0, 400);

// ---------- CLI providers ----------

// One long-lived `claude -p` process per task: no start-up cost per step, and Claude
// remembers everything it has seen and done during the task.
class ClaudeSession {
  constructor({ system, model, effort }) {
    this.key = `${model}|${effort}`;
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--tools', '', '--no-session-persistence', '--strict-mcp-config', '--system-prompt', system];
    if (model) args.push('--model', model);
    if (effort) args.push('--effort', effort);
    this.proc = spawn('claude', args, { env: ENV, cwd: os.tmpdir() });
    this.waiters = [];
    this.stderr = '';
    let buf = '';
    this.proc.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.includes('"type":"result"')) continue;
        const w = this.waiters.shift();
        try {
          const ev = JSON.parse(line);
          if (ev.is_error) w?.reject(new Error(`Claude: ${ev.result || ev.subtype}`)); else w?.resolve(ev.result);
        } catch (e) { w?.reject(e); }
      }
    });
    this.proc.stderr.on('data', d => (this.stderr += d));
    const fail = err => { this.dead = true; this.waiters.splice(0).forEach(w => w.reject(err)); };
    this.proc.on('error', e => fail(e.code === 'ENOENT' ? new Error('"claude" is not installed or not on PATH') : e));
    this.proc.on('close', code => fail(new Error(`Claude CLI exited (${code}): ${tail(this.stderr)}`)));
  }
  ask({ prompt, imageB64, signal }) {
    if (this.dead) return Promise.reject(new Error('Claude session ended'));
    return new Promise((resolve, reject) => {
      const onAbort = () => { this.close(); reject(new Error('Stopped')); };
      signal?.addEventListener('abort', onAbort, { once: true });
      const done = f => v => { signal?.removeEventListener('abort', onAbort); f(v); };
      this.waiters.push({ resolve: done(resolve), reject: done(reject) });
      const content = [{ type: 'text', text: prompt }];
      if (imageB64) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageB64 } });
      this.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');
    });
  }
  close() { if (!this.dead) { this.dead = true; this.proc.kill(); } }
}

let warm = null; // a pre-started session waiting for the next task
function claudeKey(settings) {
  const cfg = settings.providers.claude || {};
  return `${cfg.cliModel || ''}|${effortFor(settings)}`;
}
function prewarm(settings, system) {
  const cfg = settings.providers.claude || {};
  if (cfg.mode === 'api') return;
  if (warm && !warm.dead && warm.key === claudeKey(settings)) return;
  warm?.close();
  warm = new ClaudeSession({ system, model: cfg.cliModel, effort: effortFor(settings) });
  clearTimeout(warm.idle);
  warm.idle = setTimeout(() => { warm?.close(); warm = null; }, 5 * 60 * 1000);
}
function openClaudeSession(settings, system) {
  let s = warm;
  warm = null;
  if (s && !s.dead && s.key === claudeKey(settings)) { clearTimeout(s.idle); return s; }
  s?.close();
  const cfg = settings.providers.claude || {};
  return new ClaudeSession({ system, model: cfg.cliModel, effort: effortFor(settings) });
}

const effortFor = settings => (settings.speed === 'careful' ? 'medium' : 'low');

async function claudeCli({ system, prompt, imageB64, model, signal }) {
  const msg = {
    type: 'user',
    message: {
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageB64 } },
      ],
    },
  };
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--tools', '', '--no-session-persistence', '--strict-mcp-config', '--system-prompt', system];
  if (model) args.push('--model', model);
  const { code, stdout, stderr } = await run('claude', args, { input: JSON.stringify(msg) + '\n', signal });
  for (const line of stdout.split('\n').reverse()) {
    if (!line.includes('"type":"result"')) continue;
    const ev = JSON.parse(line);
    if (ev.is_error) throw new Error(`Claude: ${ev.result || ev.subtype}`);
    return ev.result;
  }
  throw new Error(`Claude CLI failed (exit ${code}): ${tail(stderr) || tail(stdout)}`);
}

async function codexCli({ system, prompt, imagePath, model, effort, signal }) {
  const out = path.join(os.tmpdir(), `freefall-codex-${Date.now()}.txt`);
  const args = ['exec', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-i', imagePath, '-o', out];
  if (model) args.push('-m', model);
  args.push('-c', `model_reasoning_effort="${effort || 'low'}"`);
  args.push('-');
  const { code, stderr } = await run('codex', args, { input: `${system}\n\n${prompt}`, signal });
  try {
    return fs.readFileSync(out, 'utf8');
  } catch {
    throw new Error(`Codex CLI failed (exit ${code}): ${tail(stderr)}`);
  } finally {
    fs.rm(out, () => {});
  }
}

async function antigravityCli({ system, prompt, imagePath, model, effort, signal }) {
  const dir = path.dirname(imagePath);
  const full = `${system}\n\nFirst use view_file to look at the current screenshot: ${imagePath}\n` +
    `Do not use any other tool and do not change anything on the computer yourself.\n\n${prompt}`;
  const args = ['--output-format', 'json', '--add-dir', dir, '--disable-slash-commands', '--effort', effort || 'low'];
  if (model) args.push('--model', model);
  args.push(`-p=${full}`);
  const { code, stdout, stderr } = await run('agy', args, { signal, cwd: dir });
  let res;
  try { res = JSON.parse(stdout.trim().split('\n').pop()); } catch {
    throw new Error(`Antigravity CLI failed (exit ${code}): ${tail(stderr) || tail(stdout)}`);
  }
  if (res.status !== 'SUCCESS') throw new Error(`Antigravity: ${res.error || res.status}`);
  return res.response;
}

// ---------- API providers (optional) ----------

async function postJson(url, headers, body, signal) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function claudeApi({ system, prompt, imageB64, model, key, signal }) {
  if (!key) throw new Error('Add your Anthropic API key in Settings, or switch Claude to CLI mode.');
  const j = await postJson('https://api.anthropic.com/v1/messages',
    { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    {
      model: model || 'claude-sonnet-5-5', max_tokens: 2048, system,
      messages: [{ role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageB64 } },
      ] }],
    }, signal);
  return j.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
}

async function codexApi({ system, prompt, imageB64, model, key, signal }) {
  if (!key) throw new Error('Add your OpenAI API key in Settings, or switch Codex to CLI mode.');
  const j = await postJson('https://api.openai.com/v1/responses',
    { authorization: `Bearer ${key}` },
    {
      model: model || 'gpt-5', instructions: system,
      input: [{ role: 'user', content: [
        { type: 'input_text', text: prompt },
        { type: 'input_image', image_url: `data:image/jpeg;base64,${imageB64}` },
      ] }],
    }, signal);
  if (j.output_text) return j.output_text;
  return (j.output || []).flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('\n');
}

async function antigravityApi({ system, prompt, imageB64, model, key, signal }) {
  if (!key) throw new Error('Add your Google AI (Gemini) API key in Settings, or switch Antigravity to CLI mode.');
  const m = model || 'gemini-2.5-flash';
  const j = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`,
    { 'x-goog-api-key': key },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType: 'image/jpeg', data: imageB64 } }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }, signal);
  return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
}

const PROVIDERS = {
  claude: { label: 'Claude', cli: claudeCli, api: claudeApi, keyName: 'anthropicKey' },
  codex: { label: 'Codex', cli: codexCli, api: codexApi, keyName: 'openaiKey' },
  antigravity: { label: 'Antigravity', cli: antigravityCli, api: antigravityApi, keyName: 'googleKey' },
};

async function ask(providerId, settings, req) {
  const p = PROVIDERS[providerId];
  if (!p) throw new Error(`Unknown provider ${providerId}`);
  const cfg = settings.providers[providerId] || {};
  const mode = cfg.mode === 'api' ? 'api' : 'cli';
  const model = mode === 'api' ? cfg.apiModel : cfg.cliModel;
  if (mode === 'cli' && req.session) return req.session.ask(req);
  return p[mode]({ ...req, model: model || undefined, effort: effortFor(settings), key: settings[p.keyName] });
}

// Returns a persistent session for providers that support one (Claude CLI), else null.
function openSession(providerId, settings, system) {
  const cfg = settings.providers[providerId] || {};
  if (providerId === 'claude' && cfg.mode !== 'api') return openClaudeSession(settings, system);
  return null;
}

async function checkClis() {
  const which = async c => (await run('/bin/sh', ['-c', `command -v ${c}`]).catch(() => ({ code: 1 }))).code === 0;
  return { claude: await which('claude'), codex: await which('codex'), antigravity: await which('agy') };
}

module.exports = { ask, openSession, prewarm, checkClis, run, PROVIDERS, ENV };
