const { contextBridge, ipcRenderer } = require('electron');

const on = channel => cb => ipcRenderer.on(channel, (_e, data) => cb(data));

contextBridge.exposeInMainWorld('freefall', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: s => ipcRenderer.invoke('settings:set', s),
  checkEnv: () => ipcRenderer.invoke('env:check'),
  openPermission: which => ipcRenderer.invoke('perm:open', which),
  transcribe: (buf, mime, local = false) => ipcRenderer.invoke('voice:transcribe', { buf, mime, local }),
  run: (task, provider) => ipcRenderer.invoke('agent:run', { task, provider }),
  stop: () => ipcRenderer.send('agent:stop'),
  confirmReply: ok => ipcRenderer.send('agent:confirm-reply', ok),
  setHeight: h => ipcRenderer.send('ui:height', h),
  drag: (phase, x, y) => ipcRenderer.send('ui:drag', { phase, x, y }),
  resetPosition: () => ipcRenderer.send('ui:reset-position'),
  prewarm: provider => ipcRenderer.send('agent:prewarm', provider),
  hide: () => ipcRenderer.send('ui:hide'),
  quit: () => ipcRenderer.send('ui:quit'),
  onStatus: on('agent:status'),
  onStep: on('agent:step'),
  onConfirm: on('agent:confirm'),
  onDone: on('agent:done'),
  onSummon: on('summon'),
  onProvider: on('provider'),
  onPtt: on('ptt'),
});
