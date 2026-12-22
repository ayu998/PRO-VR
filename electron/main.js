/* Pro VR desktop shell (Electron)
   - Serves this folder on http://127.0.0.1 and opens Pro VR in a Chromium window.
   - <webview> screens in index.html become REAL Brave Search / real YouTube: logins, cookies, any website.
   - Exposes a small bridge (preload.js): open a URL in installed Brave (fallback Chrome / Edge), and Windows voice recognition. */
const { app, BrowserWindow, session, ipcMain, shell, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

/* dev (Start-Pro-VR-Laptop.bat -> electron/main.js): project files live in .. ;
   installed app (resources/app/main.js + index.html next to it): files live right here */
const PACKAGED = !fs.existsSync(path.join(__dirname, '..', 'index.html'));
const ROOT = PACKAGED ? __dirname : path.join(__dirname, '..');
const PORT_START = 8765;

/* keep cookies / logins between runs: dev stores inside the project, the installed app uses %APPDATA%\Pro VR */
if (!PACKAGED) { try { app.setPath('userData', path.join(__dirname, 'user-data')); } catch {} }
if (process.platform === 'win32') { try { app.setAppUserModelId('com.provr.app'); } catch {} }
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let mainWindow = null;
/* guest webviews currently in Pro VR's in-window (pseudo) fullscreen — reported by electron/guest-preload.js */
const guestWinFs = new Set();
ipcMain.on('provr-pfs-state', (e, on) => { try { if (e && e.sender){ if (on) guestWinFs.add(e.sender.id); else guestWinFs.delete(e.sender.id); } } catch {} });

/* ---------- tiny static file server for this folder ---------- */
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4'};
function startServer(port){
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        let p = decodeURIComponent((req.url || '/').split('?')[0]);
        if (p === '/' || p === '') p = '/index.html';
        const file = path.normalize(path.join(ROOT, p));
        if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
        fs.stat(file, (err, st) => {
          if (err || !st.isFile()) { res.writeHead(404, {'Content-Type': 'text/plain'}); res.end('Not found'); return; }
          res.writeHead(200, {'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store'});
          fs.createReadStream(file).pipe(res);
        });
      } catch { res.writeHead(500); res.end(); }
    });
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => resolve(srv));
  });
}
async function serve(){
  for (let p = PORT_START; p < PORT_START + 20; p++){
    try { return {srv: await startServer(p), port: p}; } catch (e) { if (e.code !== 'EADDRINUSE') throw e; }
  }
  throw new Error('No free local port');
}

/* ---------- permissions (camera, mic, geolocation, fullscreen…) for every session, including webview's persist:skv ---------- */
const ALLOW_PERMS = new Set(['media', 'audioCapture', 'videoCapture', 'geolocation', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'notifications', 'display-capture', 'speaker-selection']);
function wireSession(ses){
  try {
    ses.setPermissionRequestHandler((wc, permission, cb) => cb(ALLOW_PERMS.has(permission)));
    ses.setPermissionCheckHandler((wc, permission) => ALLOW_PERMS.has(permission));
  } catch {}
}
app.on('session-created', wireSession);

/* ---------- real installed Brave (fallback: Chrome, Edge, then system default browser) ---------- */
function findBrave(){
  const env = process.env, list = [
    env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    env.PROGRAMFILES && path.join(env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    env['PROGRAMFILES(X86)'] && path.join(env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ].filter(Boolean);
  for (const f of list){ try { if (fs.existsSync(f)) return f; } catch {} }
  return null;
}
function openInBrave(url){
  const u = /^(https?|about):/i.test(String(url || '')) ? url : 'https://search.brave.com/';
  const exe = findBrave();
  if (exe){
    try { spawn(exe, [u], {detached: true, stdio: 'ignore'}).unref(); return; } catch {}
  }
  try { shell.openExternal(u); } catch {}
}

/* ---------- Windows voice recognition (System.Speech) for use inside Electron ---------- */
let voiceProc = null;
function sendVoice(d){ try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('skv:voice', d); } catch {} }
function stopVoiceProc(){
  if (!voiceProc) return;
  const p = voiceProc; voiceProc = null;
  try { p.kill(); } catch {}
}
function startVoiceProc(lang){
  stopVoiceProc();
  const script = path.join(__dirname, 'voice.ps1');
  let p;
  try { p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Lang', String(lang || 'en-US')], {windowsHide: true}); }
  catch (e) { sendVoice({type: 'error', message: 'Could not start Windows speech (PowerShell)'}); return; }
  voiceProc = p;
  let buf = '', done = false;
  const finish = d => { if (!done){ done = true; sendVoice(d); } };
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', chunk => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0){
      const line = buf.slice(0, i).replace(/\r$/, '').trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      const tab = line.indexOf('\t'), tag = (tab < 0 ? line : line.slice(0, tab)).trim(), rest = tab < 0 ? '' : line.slice(tab + 1).trim();
      if (tag === 'READY') sendVoice({type: 'ready', lang: rest});
      else if (tag === 'FINAL' && rest){ finish({type: 'final', text: rest}); stopVoiceProc(); }
      else if (tag === 'ERR'){ finish({type: 'error', message: rest || 'Speech recognition failed'}); stopVoiceProc(); }
      else if (tag === 'END'){ finish({type: 'end'}); }
    }
  });
  p.on('error', e => finish({type: 'error', message: e.message}));
  p.on('exit', () => { if (voiceProc === p){ voiceProc = null; finish({type: 'end'}); } });
  setTimeout(() => { if (voiceProc === p) stopVoiceProc(); }, 22000);
}
ipcMain.on('skv:voice-start', (e, lang) => startVoiceProc(lang));
ipcMain.on('skv:voice-stop', () => stopVoiceProc());
ipcMain.on('skv:open-brave', (e, url) => openInBrave(url));
ipcMain.on('skv:open-chrome', (e, url) => openInBrave(url));   // old channel name kept for compatibility
ipcMain.on('skv:quit', () => { try { app.quit(); } catch {} });

/* ---------- app lifecycle ---------- */
function chromeUA(){
  // make the app look like a plain desktop Chrome browser so Brave Search / YouTube allow sign-in normally.
  // (built from scratch: packaged Electron puts the app's own name/version token into userAgentFallback, e.g. "ProVR/1.0.0")
  const raw = String(app.userAgentFallback || '');
  const m = raw.match(/Chrome\/[\d.]+/);
  const chrome = m ? m[0] : 'Chrome/130.0.0.0';
  const plat = process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64'
    : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7'
    : 'X11; Linux x86_64';
  return 'Mozilla/5.0 (' + plat + ') AppleWebKit/537.36 (KHTML, like Gecko) ' + chrome + ' Safari/537.36';
}
function chromeHints(){
  const ua = chromeUA();
  const m = ua.match(/Chrome\/(\d+)(?:\.(\d+)\.(\d+)\.(\d+))?/) || [];
  const major = m[1] || '130';
  const full = m[2] ? (m[1] + '.' + m[2] + '.' + m[3] + '.' + m[4]) : (major + '.0.0.0');
  return {
    brands: '"Google Chrome";v="' + major + '", "Chromium";v="' + major + '", "Not:A-Brand";v="24"',
    full: '"Google Chrome";v="' + full + '", "Chromium";v="' + full + '", "Not:A-Brand";v="24.0.0.0"',
    fullSingle: '"' + full + '"'
  };
}
/* make the real browser screens look like desktop Chrome to Google sign-in (client-hint headers + guest-preload.js on each webview) */
function wireGuestSession(ses){
  try {
    const hints = chromeHints();
    ses.webRequest.onBeforeSendHeaders((details, cb) => {
      try {
        const h = details.requestHeaders || {};
        for (const k of Object.keys(h)){
          const lk = k.toLowerCase();
          if (lk === 'sec-ch-ua') h[k] = hints.brands;
          else if (lk === 'sec-ch-ua-full-version-list') h[k] = hints.full;
          else if (lk === 'sec-ch-ua-full-version') h[k] = hints.fullSingle;
        }
      } catch {}
      cb({requestHeaders: details.requestHeaders});
    });
  } catch {}
}
function createWindow(port){
  mainWindow = new BrowserWindow({
    width: 1560, height: 940, minWidth: 900, minHeight: 600, show: false,
    title: 'Pro VR', icon: path.join(__dirname, 'icon.ico'), backgroundColor: '#05070c', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true, contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false
    }
  });
  mainWindow.once('ready-to-show', () => { try { mainWindow.show(); mainWindow.focus(); } catch {} });
  mainWindow.webContents.on('context-menu', () => {});
  mainWindow.webContents.setWindowOpenHandler(({url}) => {
    if (/^https?:/i.test(url)){ openInBrave(url); }
    return {action: 'deny'};
  });
  mainWindow.webContents.on('before-input-event', (ev, input) => {
    if (input.type === 'keyDown' && input.key === 'F11'){ mainWindow.setFullScreen(!mainWindow.isFullScreen()); ev.preventDefault(); }
    else if (input.type === 'keyDown' && input.key === 'F12'){ mainWindow.webContents.toggleDevTools(); ev.preventDefault(); }
  });
  // safety net: guest screens keep HTML fullscreen inside their own window (electron/guest-preload.js); if anything
  // still triggers native HTML fullscreen (a cross-origin iframe, Chromium's native video controls), leave it at once
  // so the whole monitor never stays taken over.
  mainWindow.webContents.on('enter-html-full-screen', () => {
    try { if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) mainWindow.setFullScreen(false); } catch {}
  });
  mainWindow.on('closed', () => { stopVoiceProc(); mainWindow = null; });
  const url = 'http://127.0.0.1:' + port + '/index.html?mode=desk';
  mainWindow.loadURL(url);
  if (process.env.SKV_DEVTOOLS === '1') mainWindow.webContents.openDevTools({mode: 'detach'});
}

if (!app.requestSingleInstanceLock()){
  app.quit();
} else {
app.on('second-instance', () => {
  try {
    if (mainWindow && !mainWindow.isDestroyed()){
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show(); mainWindow.focus();
    }
  } catch {}
});
app.whenReady().then(async () => {
  const ua = chromeUA();
  try { app.userAgentFallback = ua; } catch {}
  for (const ses of [session.defaultSession, session.fromPartition('persist:skv')]){
    try { ses.setUserAgent(ua); } catch {}
    wireSession(ses);
  }
  wireGuestSession(session.fromPartition('persist:skv'));
  // popups / target=_blank inside webviews become new Pro VR screens (or open in external Brave if the app is closed).
  // Google / YouTube sign-in popups are allowed as real child windows so login works inside the YouTube / Brave screen.
  const AUTH_POPUP = /^https:\/\/([a-z0-9-]+\.)*(accounts\.google\.com|accounts\.youtube\.com|consent\.youtube\.com|google\.com)(:\d+)?(\/|$)/i;
  app.on('web-contents-created', (ev, contents) => {
    try {
      contents.setWindowOpenHandler(({url}) => {
        const isPopup = /^https?:/i.test(url) && contents.getType() === 'webview';
        if (isPopup && AUTH_POPUP.test(url)){
          return {action: 'allow', overrideBrowserWindowOptions: {
            width: 560, height: 700, parent: (mainWindow && !mainWindow.isDestroyed()) ? mainWindow : undefined,
            autoHideMenuBar: true, backgroundColor: '#ffffff', title: 'Sign in',
            webPreferences: {contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false}
          }};
        }
        if (/^https?:/i.test(url)){
          if (mainWindow && !mainWindow.isDestroyed() && contents.getType() === 'webview') mainWindow.webContents.send('skv:new-window', url);
          else openInBrave(url);
        }
        return {action: 'deny'};
      });
      if (contents.getType() === 'webview'){
        contents.on('will-prevent-unload', e => { try { e.preventDefault(); } catch {} });
        // Esc inside a focused web page returns from Interact / Touch mode to 3D (without blocking the page's own Esc handling)
        contents.on('before-input-event', (e, input) => {
          if (input && input.type === 'keyDown' && mainWindow && !mainWindow.isDestroyed()){
            if (input.key === 'Escape'){
              // while the page is in in-window video fullscreen, Esc is handled inside the page (leaves fullscreen only)
              if (guestWinFs.has(contents.id)) return;
              try { mainWindow.webContents.send('skv:esc'); } catch {}
            } else if (input.key === 'Home' && !input.control && !input.alt && !input.meta && !input.shift){
              // Home key typed inside a focused real YouTube / Brave page → back to the Main screen (and the page itself ignores it)
              try { mainWindow.webContents.send('skv:home'); e.preventDefault(); } catch {}
            }
          }
        });
        contents.on('destroyed', () => { try { guestWinFs.delete(contents.id); } catch {} });
      }
    } catch {}
  });
  let served;
  try { served = await serve(); } catch (e) { console.error('server failed', e); app.quit(); return; }
  createWindow(served.port);
});
}
app.on('window-all-closed', () => { stopVoiceProc(); app.quit(); });
app.on('before-quit', () => stopVoiceProc());
