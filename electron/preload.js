/* bridge between Pro VR (index.html) and the Electron shell */
const { contextBridge, ipcRenderer } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

contextBridge.exposeInMainWorld('skvNative', {
  isElectron: true,
  platform: process.platform,
  guestPreload: pathToFileURL(path.join(__dirname, 'guest-preload.js')).href,   // Chrome-like hints for the real browser screens (Google sign-in)
  openBrave: url => ipcRenderer.send('skv:open-brave', String(url || '')),
  openChrome: url => ipcRenderer.send('skv:open-brave', String(url || '')),   // old name kept for compatibility
  voiceStart: lang => ipcRenderer.send('skv:voice-start', String(lang || 'en-US')),
  voiceStop: () => ipcRenderer.send('skv:voice-stop'),
  onVoice: cb => {
    const h = (_e, d) => { try { cb(d); } catch {} };
    ipcRenderer.on('skv:voice', h);
    return () => ipcRenderer.removeListener('skv:voice', h);
  },
  onNewWindow: cb => {
    const h = (_e, url) => { try { cb(url); } catch {} };
    ipcRenderer.on('skv:new-window', h);
    return () => ipcRenderer.removeListener('skv:new-window', h);
  },
  onEsc: cb => {
    const h = () => { try { cb(); } catch {} };
    ipcRenderer.on('skv:esc', h);
    return () => ipcRenderer.removeListener('skv:esc', h);
  },
  onHome: cb => {
    const h = () => { try { cb(); } catch {} };
    ipcRenderer.on('skv:home', h);
    return () => ipcRenderer.removeListener('skv:home', h);
  }
});
