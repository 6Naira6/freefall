const ff = window.freefall;
const $ = s => document.querySelector(s);
const LABELS = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };
const ORDER = ['claude', 'codex', 'antigravity'];

let settings;
let provider = 'claude';
let busy = false;
let liveItem = null;
let clis = { claude: true, codex: true, antigravity: true };
let lastTask = '';
let fadeTimer = null;

const panel = $('#panel');
const isOpen = el => !el.classList.contains('hidden');
const show = (el, on) => el.classList.toggle('hidden', !on);

// ---------- layout ----------
function refreshPanel() {
  const ideas = !busy && !$('#task').value && document.activeElement === $('#task') &&
    !$('#feed').children.length && !isOpen($('#menu')) && !isOpen($('#settings')) && !isOpen($('#confirm'));
  show($('#ideas'), ideas);
  const any = ['#setup', '#menu', '#ideas', '#confirm', '#settings'].some(s => isOpen($(s))) || $('#feed').children.length;
  show(panel, any);
}
new ResizeObserver(() => ff.setHeight($('#root').getBoundingClientRect().height)).observe($('#root'));

function closeOverlays() { show($('#menu'), false); show($('#settings'), false); refreshPanel(); }

// ---------- dragging (grip, or any empty part of the bar) ----------
function startDrag(e) {
  if (e.button !== 0) return;
  if (e.target !== $('#grip') && e.target !== $('#bar') && e.target !== $('#orb') && e.target !== $('#timer')) return;
  e.preventDefault();
  const el = e.currentTarget;
  el.setPointerCapture(e.pointerId);
  document.body.classList.add('dragging');
  ff.drag('start', e.screenX, e.screenY);
  const move = ev => ff.drag('move', ev.screenX, ev.screenY);
  const up = ev => {
    ff.drag('end', ev.screenX, ev.screenY);
    document.body.classList.remove('dragging');
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
}
$('#bar').addEventListener('pointerdown', startDrag);
$('#grip').addEventListener('dblclick', () => ff.resetPosition());

// ---------- model picker ----------
function setProvider(p) {
  provider = p;
  document.body.dataset.p = p;
  $('#model').dataset.p = p;
  $('#model-name').textContent = LABELS[p];
  document.querySelectorAll('#menu button').forEach(b => b.classList.toggle('on', b.dataset.p === p));
  show($('#menu'), false);
  refreshPanel();
  $('#task').focus();
  if ($('#task').value) ff.prewarm(p);
}
$('#model').addEventListener('click', () => {
  const open = !isOpen($('#menu'));
  closeOverlays();
  show($('#menu'), open);
  refreshPanel();
});
document.querySelectorAll('#menu button').forEach(b => b.addEventListener('click', () => setProvider(b.dataset.p)));

// ---------- ideas ----------
document.querySelectorAll('#ideas button').forEach(b => b.addEventListener('mousedown', e => {
  e.preventDefault();
  $('#task').value = b.textContent;
  start();
}));
$('#task').addEventListener('focus', refreshPanel);
$('#task').addEventListener('blur', () => setTimeout(refreshPanel, 100));
let warmTimer;
$('#task').addEventListener('input', () => {
  refreshPanel();
  clearTimeout(warmTimer);
  if ($('#task').value.length > 2) warmTimer = setTimeout(() => ff.prewarm(provider), 300);
});

// ---------- feed ----------
function addItem(cls, say, acts, ms) {
  cancelFade();
  const li = document.createElement('li');
  li.className = cls;
  li.innerHTML = '<span class="dot"></span><div><div class="say"></div><div class="acts"></div></div><span class="ms"></span>';
  li.querySelector('.say').textContent = say;
  if (acts) li.querySelector('.acts').textContent = acts; else li.querySelector('.acts').remove();
  if (ms) li.querySelector('.ms').textContent = ms;
  $('#feed').appendChild(li);
  while ($('#feed').children.length > 30) $('#feed').firstChild.remove();
  refreshPanel();
  panel.scrollTop = panel.scrollHeight;
  return li;
}
function setLive(text) {
  if (!liveItem) liveItem = addItem('live', text);
  else liveItem.querySelector('.say').textContent = text;
  $('#feed').appendChild(liveItem);
  panel.scrollTop = panel.scrollHeight;
}
function clearLive() { liveItem?.remove(); liveItem = null; refreshPanel(); }

function cancelFade() { clearTimeout(fadeTimer); panel.classList.remove('fading'); }
function scheduleFade() {
  cancelFade();
  fadeTimer = setTimeout(() => {
    if (panel.matches(':hover') || busy || isOpen($('#confirm')) || isOpen($('#settings'))) return scheduleFade();
    panel.classList.add('fading');
    setTimeout(() => { if (panel.classList.contains('fading')) { $('#feed').replaceChildren(); panel.classList.remove('fading'); refreshPanel(); } }, 260);
  }, 9000);
}

// ---------- run ----------
let timerInt, t0;
function setBusy(b) {
  busy = b;
  document.body.classList.toggle('busy', b);
  $('#go').title = b ? 'Stop (⌃Esc)' : 'Go (Enter)';
  $('#go').innerHTML = b
    ? '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>'
    : '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M4 12h12.17l-5.58-5.59L12 5l8 7-8 7-1.41-1.41L16.17 13H4z"/></svg>';
  $('#task').placeholder = b ? 'Working… (Esc or ⌃Esc to stop)' : 'What should I do?';
  clearInterval(timerInt);
  show($('#timer'), b);
  if (b) { t0 = Date.now(); timerInt = setInterval(() => ($('#timer').textContent = `${((Date.now() - t0) / 1000).toFixed(0)}s`), 250); }
}

async function start() {
  const task = $('#task').value.trim();
  if (!task || busy) return;
  if (!clis[provider] && settings.providers[provider].mode !== 'api') {
    addItem('fail', `The ${LABELS[provider]} CLI isn't installed. Pick another AI, or switch it to API mode in Settings.`);
    return;
  }
  lastTask = task;
  closeOverlays();
  $('#feed').replaceChildren();
  addItem('user', task, `${LABELS[provider]} · ${settings.speed === 'careful' ? 'careful' : 'quick'}`);
  $('#task').value = '';
  setBusy(true);
  setLive('Starting…');
  const res = await ff.run(task, provider);
  if (!res.ok) { clearLive(); setBusy(false); addItem('fail', res.error); }
}

$('#ask').addEventListener('submit', e => { e.preventDefault(); start(); });
$('#go').addEventListener('click', () => (busy ? ff.stop() : start()));

document.addEventListener('keydown', e => {
  if (isOpen($('#confirm'))) {
    if (e.key === 'Enter') { e.preventDefault(); answer(true); }
    if (e.key === 'Escape') { e.preventDefault(); answer(false); }
    return;
  }
  if (e.key === 'Escape') {
    if (recorder) return stopListening(true);
    if (busy) return ff.stop();
    if (isOpen($('#menu')) || isOpen($('#settings'))) return closeOverlays();
    return ff.hide();
  }
  if (e.metaKey && ['1', '2', '3'].includes(e.key) && !busy) { e.preventDefault(); setProvider(ORDER[+e.key - 1]); }
  if (e.metaKey && e.key === ',') { e.preventDefault(); $('#gear').click(); }
  if (e.key === 'ArrowUp' && document.activeElement === $('#task') && !$('#task').value && lastTask) { e.preventDefault(); $('#task').value = lastTask; }
});

ff.onStatus(t => setLive(t));
ff.onStep(s => {
  addItem('', s.say || `Step ${s.step}`, s.actions.join(' · '), `${(s.thinkMs / 1000).toFixed(1)}s`);
  if (liveItem) $('#feed').appendChild(liveItem);
});
ff.onConfirm(req => {
  $('#confirm-reason').textContent = req.reason;
  $('#confirm-actions').replaceChildren(...req.actions.map(a => Object.assign(document.createElement('li'), { textContent: a })));
  show($('#confirm'), true);
  refreshPanel();
  $('#approve').focus();
});
function answer(ok) {
  show($('#confirm'), false);
  refreshPanel();
  ff.confirmReply(ok);
}
$('#approve').addEventListener('click', () => answer(true));
$('#deny').addEventListener('click', () => answer(false));
ff.onDone(r => {
  clearLive();
  show($('#confirm'), false);
  addItem(r.ok ? 'done' : 'fail', r.message, null, r.seconds ? `${r.seconds.toFixed(0)}s total` : '');
  setBusy(false);
  scheduleFade();
});
panel.addEventListener('mouseenter', cancelFade);
panel.addEventListener('mouseleave', () => { if (!busy && $('#feed').children.length) scheduleFade(); });

// ---------- voice: click (or ⌥⇧Space) to talk, stops by itself when you stop talking ----------
let recorder = null, audioCtx = null, vadInt = null, discard = false;
async function startListening({ hold = false } = {}) {
  if (recorder || busy) return;
  pauseWake(true);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { addItem('fail', 'Microphone blocked — allow Freefall in System Settings › Privacy & Security › Microphone.'); return; }
  const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
  const chunks = [];
  discard = false;
  recorder = new MediaRecorder(stream, { mimeType: mime });
  recorder.ondataavailable = e => chunks.push(e.data);

  // Simple voice-activity detection.
  audioCtx = new AudioContext();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  audioCtx.createMediaStreamSource(stream).connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  let heard = false, lastLoud = Date.now(), startedAt = Date.now(), noise = 0.004;
  vadInt = setInterval(() => {
    analyser.getFloatTimeDomainData(data);
    const rms = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
    if (Date.now() - startedAt < 300) noise = Math.max(noise, rms * 1.5); // calibrate to the room
    $('#orb').style.transform = `scale(${1 + Math.min(rms * 25, 1.2)})`;
    if (rms > Math.max(0.012, noise * 2)) { heard = true; lastLoud = Date.now(); }
    const now = Date.now();
    if (hold) { if (now - startedAt > 60000) stopListening(false); return; } // push-to-talk: you decide when it ends
    if ((heard && now - lastLoud > 1200) || (!heard && now - startedAt > 7000) || now - startedAt > 30000) stopListening(!heard);
  }, 50);

  recorder.onstop = async () => {
    clearInterval(vadInt); vadInt = null;
    stream.getTracks().forEach(t => t.stop());
    audioCtx?.close(); audioCtx = null;
    $('#orb').style.transform = '';
    document.body.classList.remove('listening');
    recorder = null;
    pauseWake(false);
    const blob = new Blob(chunks, { type: mime });
    if (discard || blob.size < 3000) { $('#task').placeholder = 'What should I do?'; if (discard) addItem('fail', 'Didn\'t hear anything — try again.'); scheduleFade(); return; }
    $('#task').placeholder = 'Transcribing…';
    try {
      const text = await ff.transcribe(await blob.arrayBuffer(), mime);
      if (!text) { addItem('fail', 'Didn\'t catch that — try again, a little closer to the mic.'); scheduleFade(); return; }
      $('#task').value = text;
      if (settings.autoRunVoice !== false) start(); else { $('#task').focus(); ff.prewarm(provider); }
    } catch (e) {
      addItem('fail', String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally { if (!busy) $('#task').placeholder = 'What should I do?'; }
  };
  recorder.start();
  ff.prewarm(provider);
  document.body.classList.add('listening');
  $('#task').placeholder = hold ? 'Listening… release Right ⌥ when done' : 'Listening… just talk, I\'ll stop when you do';
}
function stopListening(throwAway = false) {
  if (!recorder || recorder.state !== 'recording') return;
  discard = throwAway;
  recorder.stop();
}
$('#mic').addEventListener('click', () => (recorder ? stopListening(false) : startListening()));
ff.onSummon(({ voice }) => {
  $('#task').focus();
  if (voice) (recorder ? stopListening(false) : startListening());
});

ff.onProvider(p => { if (!busy) setProvider(p); });

// Hold Right Option anywhere to talk.
ff.onPtt(state => {
  if (state === 'start') startListening({ hold: true });
  else if (state === 'stop') stopListening(false);
  else if (state === 'cancel') stopListening(true);
});

// ---------- wake word: "Hey Freefall, …" (optional; keeps the mic on) ----------
let wake = null, wakePaused = false;
function chime() {
  const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = 880; o.frequency.linearRampToValueAtTime(1320, ctx.currentTime + 0.12);
  g.gain.value = 0.08; g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
  o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.26);
  setTimeout(() => ctx.close(), 400);
}
function pauseWake(p) { wakePaused = p; }
const WAKE = /\b(?:hey|hi|ok|okay|a|hay)?[\s,]*free[\s-]?f(?:a|o)ll?s?\b[\s,.!?:-]*(.*)$/i;

async function startWake() {
  if (wake || !settings.wakeWord) return;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { addItem('fail', 'Wake word needs the microphone — allow Freefall in System Settings › Privacy & Security › Microphone.'); return; }
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
  let seg = null, segChunks = [], segStart = 0, lastLoud = 0, noise = 0.006, startedAt = Date.now();
  const int = setInterval(() => {
    analyser.getFloatTimeDomainData(data);
    const rms = Math.sqrt(data.reduce((a, v) => a + v * v, 0) / data.length);
    if (!seg) noise = noise * 0.98 + Math.min(rms, 0.05) * 0.02; // track room noise while quiet
    if (wakePaused || busy || Date.now() - startedAt < 500) { if (seg) { seg.stop(); seg = null; } return; }
    const loud = rms > Math.max(0.015, noise * 3);
    const now = Date.now();
    if (!seg && loud) {
      segChunks = []; segStart = now; lastLoud = now;
      seg = new MediaRecorder(stream, { mimeType: mime });
      const chunks = segChunks;
      seg.ondataavailable = e => chunks.push(e.data);
      seg.onstop = async () => {
        const blob = new Blob(chunks, { type: mime });
        if (blob.size < 4000 || wakePaused || busy) return;
        try {
          const text = await ff.transcribe(await blob.arrayBuffer(), mime, true);
          const m = text && text.match(WAKE);
          if (!m) return;
          const rest = m[1].trim().replace(/^[,.!?\s]+/, '');
          if (/^stop\b/i.test(rest)) { ff.stop(); return; }
          if (rest.split(/\s+/).filter(Boolean).length >= 2) { $('#task').value = rest; start(); }
          else { chime(); startListening(); }
        } catch (e) {
          addItem('fail', String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
          stopWake(); settings.wakeWord = false;
        }
      };
      seg.start();
    } else if (seg) {
      if (loud) lastLoud = now;
      if (now - lastLoud > 700 || now - segStart > 8000) { seg.stop(); seg = null; }
    }
  }, 50);
  wake = { stop: () => { clearInterval(int); try { seg?.stop(); } catch {} stream.getTracks().forEach(t => t.stop()); ctx.close(); } };
}
function stopWake() { wake?.stop(); wake = null; }
function syncWake() { if (settings.wakeWord) startWake(); else stopWake(); }

// ---------- settings ----------
const form = $('#settings');
function fillSettings() {
  for (const el of form.elements) {
    if (!el.name) continue;
    const [a, b] = el.name.split('.');
    const v = b ? settings.providers[a][b] : settings[a];
    if (el.type === 'checkbox') el.checked = v !== false; else el.value = v ?? '';
  }
  document.querySelectorAll('#speed button').forEach(b => b.classList.toggle('on', b.dataset.v === (settings.speed || 'quick')));
}
document.querySelectorAll('#speed button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('#speed button').forEach(x => x.classList.toggle('on', x === b));
}));
$('#gear').addEventListener('click', () => {
  const open = !isOpen(form);
  closeOverlays();
  if (open) fillSettings();
  show(form, open);
  refreshPanel();
});
$('#settings-close').addEventListener('click', closeOverlays);
$('#quit').addEventListener('click', () => ff.quit());
$('#reset-pos').addEventListener('click', () => ff.resetPosition());
form.addEventListener('submit', async e => {
  e.preventDefault();
  const next = { providers: structuredClone(settings.providers), speed: $('#speed button.on')?.dataset.v || 'quick' };
  for (const el of form.elements) {
    if (!el.name) continue;
    const [a, b] = el.name.split('.');
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
    if (b) next.providers[a][b] = v; else next[a] = v;
  }
  settings = await ff.setSettings(next);
  closeOverlays();
  checkSetup();
  syncWake();
});

// ---------- first-run checks ----------
async function checkSetup() {
  const env = await ff.checkEnv();
  clis = env.clis;
  document.querySelectorAll('#menu button').forEach(b => {
    const missing = !clis[b.dataset.p] && settings.providers[b.dataset.p].mode !== 'api';
    b.classList.toggle('missing', missing);
    b.title = missing ? `${LABELS[b.dataset.p]} CLI not found — install it or use API mode` : '';
  });
  const box = $('#setup');
  if (!env.accessibility) {
    box.innerHTML = '<b>One-time setup:</b> allow Freefall under <a data-perm="accessibility">Accessibility</a> (to click and type) and <a data-perm="screen">Screen Recording</a> (to see the screen), then reopen it.';
    box.querySelectorAll('a').forEach(a => a.addEventListener('click', () => ff.openPermission(a.dataset.perm)));
    show(box, true);
  } else show(box, false);
  refreshPanel();
}

(async () => {
  settings = await ff.getSettings();
  setProvider(settings.provider || 'claude');
  setBusy(false);
  await checkSetup();
  syncWake();
})();
