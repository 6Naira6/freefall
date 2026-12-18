const { app, BrowserWindow, globalShortcut, ipcMain, screen, shell, Tray, Menu, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const readline = require('readline');
const { Agent, SYSTEM_PROMPT } = require('./agent');
const { checkClis, prewarm } = require('./providers');
const { transcribe } = require('./voice');

const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
const DEFAULTS = {
  provider: 'claude',
  speed: 'quick', // quick | careful
  providers: {
    claude: { mode: 'cli', cliModel: 'sonnet', apiModel: 'claude-sonnet-5-5' },
    codex: { mode: 'cli', cliModel: '', apiModel: 'gpt-5' },
    antigravity: { mode: 'cli', cliModel: '', apiModel: 'gemini-2.5-flash' },
  },
  anthropicKey: '', openaiKey: '', googleKey: '',
  maxSteps: 30,
  confirmRisky: true,
  autoRunVoice: true,
  pushToTalk: true,   // hold Right Option to talk
  wakeWord: false,    // listen for "Hey Freefall" (keeps the mic on)
  barPos: null, // { x, bottom } — where the user dragged the bar
};

let settings = load();
function load() {
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'));
    return { ...DEFAULTS, ...s, providers: { ...DEFAULTS.providers, ...(s.providers || {}) } };
  } catch { return structuredClone(DEFAULTS); }
}
function save() {
  fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2), { mode: 0o600 });
}

const LOG_FILE = path.join(os.homedir(), 'Library', 'Logs', 'Freefall.log');
function log(line) { fs.appendFile(LOG_FILE, `${new Date().toISOString()} ${line}\n`, () => {}); }

const WIDTH = 640;
let win, ring, tray;
let height = 90;
let pendingConfirm = null;

const agent = new Agent({
  helperBin: path.join(__dirname, '..', 'native', 'freefall-input'),
  getSettings: () => settings,
});

// ---------- position: bottom-centre by default, or wherever the user dragged it ----------
function anchor() {
  const p = settings.barPos;
  if (p) {
    const d = screen.getDisplayNearestPoint({ x: p.x + WIDTH / 2, y: p.bottom - 20 });
    const wa = d.workArea;
    return {
      x: Math.min(Math.max(p.x, wa.x - WIDTH / 2), wa.x + wa.width - WIDTH / 2),
      bottom: Math.min(Math.max(p.bottom, wa.y + 80), wa.y + wa.height),
      wa,
    };
  }
  const wa = screen.getPrimaryDisplay().workArea;
  return { x: Math.round(wa.x + (wa.width - WIDTH) / 2), bottom: wa.y + wa.height - 16, wa };
}
function place(h = height) {
  height = h;
  const a = anchor();
  const hh = Math.max(70, Math.min(Math.round(h), a.wa.height - 20));
  win.setBounds({ x: Math.round(a.x), y: Math.round(a.bottom - hh), width: WIDTH, height: hh });
}

function createWindow() {
  win = new BrowserWindow({
    width: WIDTH, height,
    frame: false, transparent: true, resizable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, fullscreenable: false, show: false,
    type: 'panel',
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Keep our own bar out of the screenshots the model sees.
  if (!process.env.FREEFALL_SHOW_IN_SCREENSHOTS) win.setContentProtection(true);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { place(); win.show(); win.focus(); });

  // Little ring that flashes where Freefall clicks, so you can follow along.
  ring = new BrowserWindow({
    width: 64, height: 64, frame: false, transparent: true, resizable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, type: 'panel',
    backgroundColor: '#00000000', webPreferences: { contextIsolation: true },
  });
  ring.setIgnoreMouseEvents(true);
  ring.setAlwaysOnTop(true, 'screen-saver');
  ring.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  ring.setContentProtection(true);
  ring.loadFile(path.join(__dirname, '..', 'renderer', 'ring.html'));
}

let ringTimer;
function flashRing({ x, y }) {
  if (!ring || ring.isDestroyed()) return;
  ring.setPosition(Math.round(x - 32), Math.round(y - 32));
  ring.webContents.executeJavaScript('flash()').catch(() => {});
  ring.showInactive();
  clearTimeout(ringTimer);
  ringTimer = setTimeout(() => ring.hide(), 700);
}

// ---------- push-to-talk: hold Right Option anywhere ----------
let ptt = null, pttTimer = null, pttActive = false, pttRetry = null;
function startPushToTalk() {
  stopPushToTalk();
  if (!settings.pushToTalk) return;
  const proc = spawn(path.join(__dirname, '..', 'native', 'freefall-input'), ['--hotkey'], { stdio: ['ignore', 'pipe', 'ignore'] });
  ptt = proc;
  readline.createInterface({ input: proc.stdout }).on('line', line => {
    if (line === 'down') {
      clearTimeout(pttTimer);
      // Only a deliberate hold counts (Option is also used for shortcuts).
      pttTimer = setTimeout(() => { pttActive = true; if (!win.isVisible()) win.showInactive(); send('ptt', 'start'); }, 220);
    } else if (line === 'up' || line === 'cancel') {
      clearTimeout(pttTimer);
      if (pttActive) send('ptt', line === 'up' ? 'stop' : 'cancel');
      pttActive = false;
    }
  });
  proc.on('exit', () => {
    if (ptt !== proc) return;
    ptt = null;
    pttRetry = setTimeout(startPushToTalk, 5000); // e.g. Accessibility not granted yet
  });
}
function stopPushToTalk() {
  clearTimeout(pttRetry);
  const p = ptt; ptt = null;
  p?.kill();
}

function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

function summon(withVoice = false) {
  if (!win.isVisible()) win.show();
  app.focus({ steal: true });
  win.focus();
  send('summon', { voice: withVoice });
}

// Hand focus back to whatever app the user was in, but keep our bar visible.
function yieldFocus() {
  app.hide();
  setTimeout(() => win.showInactive(), 60);
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'trayTemplate.png'));
  img.setTemplateImage(true);
  tray = new Tray(img);
  tray.setToolTip('Freefall');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Show Freefall', accelerator: 'Alt+Space', click: () => summon(false) },
    { label: 'Talk', accelerator: 'Alt+Shift+Space', click: () => summon(true) },
    { label: 'Stop current task', accelerator: 'Control+Escape', enabled: agent.running, click: () => agent.stop() },
    { type: 'separator' },
    ...['claude', 'codex', 'antigravity'].map(p => ({
      label: { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' }[p], type: 'radio', checked: settings.provider === p,
      click: () => { settings.provider = p; save(); send('provider', p); },
    })),
    { type: 'separator' },
    { label: 'Re-centre bar', click: () => { settings.barPos = null; save(); place(); summon(false); } },
    { label: 'Open run log', click: () => shell.openPath(LOG_FILE) },
    { label: 'Open at login', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: i => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { type: 'separator' },
    { label: 'Quit Freefall', accelerator: 'Cmd+Q', click: () => app.quit() },
  ]);
  tray.on('click', () => tray.popUpContextMenu(menu()));
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
}

// Only one Freefall at a time: a second launch just brings up the bar.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win && !agent.running) summon(false); });

app.whenReady().then(() => {
  createWindow();
  createTray();
  startPushToTalk();
  globalShortcut.register('Alt+Space', () => (win.isVisible() && win.isFocused() ? win.hide() : summon(false)));
  globalShortcut.register('Alt+Shift+Space', () => summon(true));
  screen.on('display-removed', () => place());
  // Debug/testing: FREEFALL_TASK="..." starts a task right after launch, from a focused bar like a real request.
  if (process.env.FREEFALL_TASK) {
    win.webContents.once('did-finish-load', () => setTimeout(() => { summon(false); setTimeout(() => runTask(process.env.FREEFALL_TASK, process.env.FREEFALL_PROVIDER || settings.provider), 500); }, 1500));
  }
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); stopPushToTalk(); agent.dispose(); });
app.on('window-all-closed', () => app.quit());

// ---------- IPC ----------
ipcMain.handle('settings:get', () => settings);
ipcMain.handle('settings:set', (_e, next) => {
  const hadPtt = settings.pushToTalk;
  settings = { ...settings, ...next, providers: { ...settings.providers, ...(next.providers || {}) } };
  save();
  if (hadPtt !== settings.pushToTalk) startPushToTalk();
  return settings;
});
ipcMain.handle('env:check', async () => ({ clis: await checkClis(), ...(await agent.permissions().catch(() => ({ accessibility: false }))) }));
ipcMain.handle('perm:open', (_e, which) => {
  const pane = which === 'screen' ? 'Privacy_ScreenCapture' : which === 'mic' ? 'Privacy_Microphone' : 'Privacy_Accessibility';
  if (which === 'accessibility') agent.permissions(true).catch(() => {});
  shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`);
});
ipcMain.on('ui:height', (_e, h) => place(h));
ipcMain.on('ui:hide', () => win.hide());
ipcMain.on('ui:quit', () => app.quit());
ipcMain.handle('voice:transcribe', (_e, { buf, mime, local }) => transcribe(buf, mime, settings, { local }));

// Dragging: the renderer reports pointer positions in screen coordinates.
let drag = null;
ipcMain.on('ui:drag', (_e, { phase, x, y }) => {
  if (phase === 'start') { const b = win.getBounds(); drag = { dx: x - b.x, dy: y - b.y }; return; }
  if (!drag) return;
  const nx = Math.round(x - drag.dx), ny = Math.round(y - drag.dy);
  win.setPosition(nx, ny);
  if (phase === 'end') {
    const b = win.getBounds();
    settings.barPos = { x: b.x, bottom: b.y + b.height };
    save();
    drag = null;
  }
});
ipcMain.on('ui:reset-position', () => { settings.barPos = null; save(); place(); });

// Start Claude in the background while the user is still typing.
ipcMain.on('agent:prewarm', (_e, provider) => {
  if (provider === 'claude' && !agent.running) { try { prewarm(settings, SYSTEM_PROMPT); } catch { /* ignore */ } }
});

function runTask(task, provider) {
  if (agent.running) return { ok: false, error: 'Already running' };
  settings.provider = provider; save();
  yieldFocus();
  win.setFocusable(false); // keystrokes we send must never land in our own bar
  globalShortcut.register('Control+Escape', () => agent.stop()); // stop from anywhere
  log(`RUN [${provider}/${settings.providers[provider]?.mode}/${settings.speed}] ${task}`);
  const t0 = Date.now();
  agent.run(task, provider, {
    onStatus: text => send('agent:status', text),
    onStep: step => { log(`  step ${step.step} (${step.thinkMs}ms, ${step.elements} ui elements): ${step.say} :: ${step.actions.join(' | ')}`); send('agent:step', step); },
    onPoint: flashRing,
    onRetry: msg => log(`  RETRY ${msg}`),
    confirm: req => new Promise(resolve => {
      log(`  CONFIRM? ${req.reason}`);
      win.setFocusable(true);
      pendingConfirm = resolve;
      send('agent:confirm', req);
      summon(false);
    }),
    onDone: res => {
      log(`  DONE ok=${res.ok} in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${res.message}`);
      globalShortcut.unregister('Control+Escape');
      win.setFocusable(true);
      send('agent:done', { ...res, seconds: (Date.now() - t0) / 1000 });
    },
  });
  return { ok: true };
}
ipcMain.handle('agent:run', (_e, { task, provider }) => runTask(task, provider));
ipcMain.on('agent:stop', () => { agent.stop(); pendingConfirm?.(false); pendingConfirm = null; });
ipcMain.on('agent:confirm-reply', (_e, ok) => {
  const r = pendingConfirm; pendingConfirm = null;
  log(`  confirm reply: ${ok ? 'approved' : 'cancelled'}`);
  if (ok) { yieldFocus(); win.setFocusable(false); }
  r?.(!!ok);
});
