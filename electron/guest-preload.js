/* Preload for the real browser screens (<webview partition="persist:skv">): Brave Search, YouTube, any website.
   Electron's guest Chromium reports only "Chromium" in User-Agent Client Hints and exposes an empty window.chrome,
   which makes Google show "This browser or app is not secure" on the YouTube sign-in page.
   Here we expose the same client hints / chrome object as normal desktop Chrome so Google sign-in, YouTube login and
   personalised feeds work inside the floating YouTube / Brave screen. The page itself is untouched and real. */
const { contextBridge, webFrame, ipcRenderer } = require('electron');
/* A page that goes HTML-fullscreen inside a Pro VR screen is promoted to the compositor's top layer, so the Pro VR
   overlay can no longer sit above it. Add a small "Exit full screen" pill inside the page itself (only while the page
   is fullscreen) so mouse, webcam hand pinch and touch can all leave fullscreen without a keyboard — Esc still works. */
function addFullscreenExit(){
  try {
    if (window.__provrFsExit) return;
    window.__provrFsExit = true;
    let btn = null, hideT = 0;
    const ensure = () => {
      // Chromium only paints descendants of the fullscreen element, so keep the pill inside it (YouTube fullscreens
      // <html>, some other sites fullscreen a player container). In the window-fullscreen emulation a <video> or
      // <iframe> itself can be the target — those cannot show children, so the pill goes to <body> instead.
      const fs = document.fullscreenElement;
      const media = /^(VIDEO|AUDIO|IFRAME|CANVAS|IMG|OBJECT|EMBED)$/i.test((fs && fs.tagName) || '');
      const root = (fs && fs.appendChild && !media) ? fs : (document.body || document.documentElement);
      if (!root) return null;
      if (!btn) btn = document.getElementById('provr-fs-exit');
      if (!btn){
        btn = document.createElement('button');
        btn.id = 'provr-fs-exit';
        btn.type = 'button';
        btn.tabIndex = -1;
        btn.textContent = '✕ Exit full screen';
        btn.title = 'Exit full screen (Esc)';
        btn.setAttribute('aria-label', 'Exit full screen');
        btn.style.cssText = 'all:initial;box-sizing:border-box;position:fixed;top:12px;right:14px;z-index:2147483647;display:none;align-items:center;gap:6px;min-height:40px;padding:0 16px;border-radius:999px;background:rgba(8,12,20,.8);border:1px solid rgba(255,255,255,.28);color:#fff;font:600 14px/1 -apple-system,system-ui,"Segoe UI",sans-serif;cursor:pointer;pointer-events:auto;user-select:none;white-space:nowrap;box-shadow:0 6px 22px rgba(0,0,0,.4)';
        btn.addEventListener('mouseenter', () => { btn.style.background = 'rgba(22,36,56,.95)'; btn.style.borderColor = 'rgba(94,224,255,.7)'; });
        btn.addEventListener('mouseleave', () => { btn.style.background = 'rgba(8,12,20,.8)'; btn.style.borderColor = 'rgba(255,255,255,.28)'; });
        btn.addEventListener('pointerdown', e => { e.stopPropagation(); });
        btn.addEventListener('mousedown', e => { e.stopPropagation(); });
        btn.addEventListener('click', e => {
          e.preventDefault(); e.stopPropagation();
          try { if (document.fullscreenElement && document.exitFullscreen) { const r = document.exitFullscreen(); if (r && r.catch) r.catch(() => {}); } } catch (err) {}
        });
      }
      if (btn.parentNode !== root) root.appendChild(btn);
      return btn;
    };
    const show = () => {
      const b = ensure(); if (!b) return;
      b.style.display = 'inline-flex';
      clearTimeout(hideT);
      hideT = setTimeout(() => { try { if (btn) btn.style.display = 'none'; } catch (e) {} }, 3200);
    };
    const sync = () => {
      try {
        if (document.fullscreenElement) show();
        else { clearTimeout(hideT); const b = ensure(); if (b) b.style.display = 'none'; }
      } catch (e) {}
    };
    const wake = () => { try { if (document.fullscreenElement) show(); } catch (e) {} };
    document.addEventListener('fullscreenchange', sync, true);
    document.addEventListener('webkitfullscreenchange', sync, true);
    document.addEventListener('mousemove', wake, true);
    document.addEventListener('pointermove', wake, true);
    document.addEventListener('pointerdown', wake, true);
    document.addEventListener('touchstart', wake, {capture: true, passive: true});
    document.addEventListener('keydown', wake, true);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, true);
    sync();
  } catch (e) {}
}

/* Window-fullscreen inside a Pro VR screen: Electron normally promotes a guest page's HTML fullscreen to the WHOLE
   app window and puts the whole monitor into fullscreen (e.g. YouTube's fullscreen button). This replaces the page's
   Fullscreen API with an in-page "fullscreen" that only fills this webview — the YouTube / Brave window. The requested
   element (YouTube's player) fills the window's content area, document.fullscreenElement / fullscreenchange keep
   working so the site's own player UI switches to its fullscreen layout, and the Pro VR top bar / 3D world / other
   windows / monitor stay as they are. guest-preload.js reports the state to the host through the data-provr-pfs*
   markers so the host can update its hint and handle Esc. Esc, the ✕ Exit full screen pill and the site's own
   fullscreen button all leave it again. */
function installWindowFullscreen(){
  try {
    if (window.__provrWinFs) return;
    window.__provrWinFs = true;
    const doc = document;
    const STYLE_ID = 'provr-winfs-style', ATTR = 'data-provr-pfs', DOC_ATTR = 'data-provr-pfs-doc';
    let cur = null;      // what document.fullscreenElement reports
    let target = null;   // element that visually fills the window (may be a player inside <html>)
    /* the browser's own fullscreen API, remembered before we replace it: a cross-origin <iframe> or Chromium's native
       video controls can still trigger real fullscreen — the host's fallback must be able to leave that too */
    const nativeElDesc = (() => { try { return Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement') || Object.getOwnPropertyDescriptor(Document.prototype, 'webkitFullscreenElement') || null; } catch (e) { return null; } })();
    const nativeFsEl = () => { try { return nativeElDesc && nativeElDesc.get ? nativeElDesc.get.call(doc) : null; } catch (e) { return null; } };
    const nativeExit = (() => { try { return Document.prototype.exitFullscreen || Document.prototype.webkitExitFullscreen || Document.prototype.webkitCancelFullScreen || null; } catch (e) { return null; } })();
    /* document.documentElement is still null while the preload runs, so always read it live */
    const CSS = [
      '[' + ATTR + '="1"]{position:fixed!important;inset:0!important;top:0!important;left:0!important;right:0!important;bottom:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;transform:none!important;float:none!important;z-index:2147483640!important;background:#000!important;border:0!important;border-radius:0!important;box-shadow:none!important;box-sizing:border-box!important;object-fit:contain!important}',
      'html[' + DOC_ATTR + '="1"],html[' + DOC_ATTR + '="1"]>body{overflow:hidden!important;width:100%!important;height:100%!important;margin:0!important;max-width:none!important;max-height:none!important}',
      'html[' + DOC_ATTR + '="1"] #movie_player,html[' + DOC_ATTR + '="1"] .html5-video-player,html[' + DOC_ATTR + '="1"] video.html5-main-video{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;z-index:2147483640!important;background:#000!important}',
      'html[' + DOC_ATTR + '="1"] video.html5-main-video{object-fit:contain!important;left:0!important;top:0!important;z-index:auto!important}'
    ].join('\n');
    const installCss = () => {
      let s = doc.getElementById(STYLE_ID);
      if (!s){
        s = doc.createElement('style'); s.id = STYLE_ID; s.textContent = CSS;
        (doc.head || doc.documentElement).appendChild(s);
      }
    };
    const fire = () => {
      try { doc.dispatchEvent(new Event('fullscreenchange', {bubbles: true})); } catch (e) {}
      try { doc.dispatchEvent(new Event('webkitfullscreenchange', {bubbles: true})); } catch (e) {}
      try { window.dispatchEvent(new Event('provr-pfs-change')); } catch (e) {}
    };
    const clearAttrs = () => {
      try { if (target && target.removeAttribute) target.removeAttribute(ATTR); } catch (e) {}
      try { if (cur && cur.removeAttribute) cur.removeAttribute(ATTR); } catch (e) {}
      try { const de = doc.documentElement; if (de) de.removeAttribute(DOC_ATTR); } catch (e) {}
      target = null;
    };
    const exit = () => {
      if (cur){
        clearAttrs();
        cur = null;
        fire();
      }
      try { if (nativeFsEl() && nativeExit){ const r = nativeExit.call(doc); if (r && r.catch) r.catch(() => {}); } } catch (e) {}
      return Promise.resolve();
    };
    const docTarget = () => {
      try {
        return doc.querySelector('#movie_player, .html5-video-player, video.html5-main-video, video') || null;
      } catch (e) { return null; }
    };
    const enter = el => {
      try {
        if (!el || el.nodeType !== 1) return Promise.reject(new TypeError('Failed to execute requestFullscreen: not an Element'));
        if (cur === el) return Promise.resolve();
        if (cur) clearAttrs();
        try { if (nativeFsEl() && nativeExit){ const r = nativeExit.call(doc); if (r && r.catch) r.catch(() => {}); } } catch (e) {}
        const de = doc.documentElement;
        if (!de) return Promise.reject(new Error('requestFullscreen: no document element'));
        installCss();
        if (el === de || el === doc.body){
          cur = el;
          de.setAttribute(DOC_ATTR, '1');
          target = docTarget();
          if (target && target !== el) target.setAttribute(ATTR, '1');
        } else {
          cur = el; target = el;
          el.setAttribute(ATTR, '1');
        }
        try { window.dispatchEvent(new Event('provr-pfs-change')); } catch (e) {}
        fire();
        return Promise.resolve();
      } catch (e) { return Promise.reject(e); }
    };
    installWindowFullscreen.__exit = exit;
    const dprop = (proto, name, get) => { try { Object.defineProperty(proto, name, {get, configurable: true}); } catch (e) {} };
    const dval = (proto, name, fn) => { try { Object.defineProperty(proto, name, {value: fn, writable: true, configurable: true}); } catch (e) {} };
    const isFs = () => !!(cur || nativeFsEl());
    dprop(Document.prototype, 'fullscreenElement', () => cur || nativeFsEl());
    dprop(Document.prototype, 'webkitFullscreenElement', () => cur || nativeFsEl());
    dprop(Document.prototype, 'fullscreen', isFs);
    dprop(Document.prototype, 'webkitFullscreen', isFs);
    dprop(Document.prototype, 'webkitIsFullScreen', isFs);
    const req = function(){ return enter(this); };
    dval(Element.prototype, 'requestFullscreen', req);
    dval(Element.prototype, 'webkitRequestFullscreen', req);
    dval(Element.prototype, 'webkitRequestFullScreen', req);
    dval(Element.prototype, 'mozRequestFullScreen', req);
    dval(Element.prototype, 'msRequestFullscreen', req);
    const ex = function(){ return exit(); };
    dval(Document.prototype, 'exitFullscreen', ex);
    dval(Document.prototype, 'webkitExitFullscreen', ex);
    dval(Document.prototype, 'webkitCancelFullScreen', ex);
    dval(Document.prototype, 'mozCancelFullScreen', ex);
    dval(Document.prototype, 'msExitFullscreen', ex);
    try { dval(HTMLVideoElement.prototype, 'webkitEnterFullscreen', function(){ return enter(this); }); } catch (e) {}
    try { dval(HTMLVideoElement.prototype, 'webkitExitFullscreen', function(){ return exit(); }); } catch (e) {}
    // Esc leaves the window fullscreen (like the browser's own fullscreen Esc) instead of closing the page / filters
    window.addEventListener('keydown', e => {
      if (cur && (e.key === 'Escape' || e.keyCode === 27)){
        try { e.preventDefault(); e.stopImmediatePropagation(); } catch (x) {}
        exit();
      }
    }, true);
    // called by the host (executeJavaScript) to make sure the page is back to windowed when the flat window closes
    window.__provrExitWindowFullscreen = exit;
  } catch (e) {}
}

/* Pro VR hand dwell-click cursor for HTML fullscreen: the page's top layer hides the Pro VR hand canvas, so draw a small
   cursor + progress ring inside the fullscreen page itself (re-parented into the fullscreen element like the exit pill).
   The Pro VR side updates it by sending {x, y, p} / {off} over the 'provr-dwell' guest IPC channel (see the listener below). */
function addDwellHud(){
  try {
    if (window.__provrDwellHud) return;
    window.__provrDwellHud = true;
    let box = null;
    const ensure = () => {
      const fs = document.fullscreenElement;
      const media = /^(VIDEO|AUDIO|IFRAME|CANVAS|IMG|OBJECT|EMBED)$/i.test((fs && fs.tagName) || '');
      const root = (fs && fs.appendChild && !media) ? fs : (document.body || document.documentElement);
      if (!root) return null;
      if (!box) box = document.getElementById('provr-dwell-cur');
      if (!box){
        box = document.createElement('div');
        box.id = 'provr-dwell-cur';
        box.style.cssText = 'all:initial;box-sizing:border-box;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none;opacity:0;transition:opacity .14s;will-change:transform';
        // build the SVG with DOM calls (YouTube enforces Trusted Types: innerHTML is blocked)
        const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('width', '72'); svg.setAttribute('height', '72'); svg.setAttribute('viewBox', '0 0 72 72');
        svg.style.cssText = 'position:absolute;left:-36px;top:-36px;overflow:visible;display:block;pointer-events:none;filter:drop-shadow(0 1px 3px rgba(0,0,0,.7))';
        const disc = attrs => { const e = document.createElementNS(NS, 'circle'); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
        svg.appendChild(disc({cx: 36, cy: 36, r: 23, fill: 'rgba(8,12,20,.2)', stroke: 'rgba(255,255,255,.92)', 'stroke-width': 2.5}));
        svg.appendChild(disc({id: 'provr-dwell-ring', cx: 36, cy: 36, r: 23, fill: 'none', stroke: '#5ee0ff', 'stroke-width': 5.5, 'stroke-linecap': 'round', transform: 'rotate(-90 36 36)', 'stroke-dasharray': 144.52, 'stroke-dashoffset': 144.52}));
        svg.appendChild(disc({cx: 36, cy: 36, r: 3.8, fill: '#5ee0ff'}));
        box.appendChild(svg);
      }
      if (box.parentNode !== root) root.appendChild(box);
      return box;
    };
    const sync = () => { try { const b = ensure(); if (b && !document.fullscreenElement) b.style.opacity = '0'; } catch (e) {} };
    document.addEventListener('fullscreenchange', sync, true);
    document.addEventListener('webkitfullscreenchange', sync, true);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, true);
    sync();
  } catch (e) {}
}

/* 'provr-dwell' updates from the Pro VR embedder (webview.send('provr-dwell', {...})): move the fullscreen cursor,
   fill the progress ring while pointing still, flash it full on a dwell click, hide it when the hand leaves / leaves fullscreen. */
let hudPulseUntil = 0;
try {
  ipcRenderer.on('provr-dwell', (ev, m) => {
    try {
      const cur = document.getElementById('provr-dwell-cur'); if (!cur) return;
      if (!m || m.off || !document.fullscreenElement){ cur.style.opacity = '0'; return; }
      const now = performance.now();
      if (m.click) hudPulseUntil = now + 280;
      cur.style.opacity = '1';
      cur.style.transform = 'translate(' + Math.round(+m.x || 0) + 'px,' + Math.round(+m.y || 0) + 'px)';
      const ring = document.getElementById('provr-dwell-ring');
      if (ring){
        const C = 144.52, p = now < hudPulseUntil ? 1 : Math.max(0, Math.min(1, +m.p || 0));
        ring.style.strokeDashoffset = String(C * (1 - p));
      }
    } catch (e) {}
  });
} catch (e) {}

/* Report window-fullscreen on/off to the Pro VR host (webview 'provr-pfs' IPC message). The markers are DOM
   attributes set by installWindowFullscreen() in the page's main world, so the isolated preload world can read them. */
try {
  let pfsOn = null, pfsObs = null;
  const pfsReport = () => {
    try {
      const de = document.documentElement;
      const on = !!(de && (de.hasAttribute('data-provr-pfs-doc') || de.hasAttribute('data-provr-pfs') || document.querySelector('[data-provr-pfs]')));
      if (on !== pfsOn){
        pfsOn = on;
        ipcRenderer.sendToHost('provr-pfs', on);                    // → webview 'ipc-message' in the Pro VR host page
        try { ipcRenderer.send('provr-pfs-state', on); } catch (e) {}   // → electron/main.js (Esc handling)
      }
    } catch (e) {}
  };
  const pfsWatch = () => {
    try {
      if (pfsObs || !window.MutationObserver || !document.documentElement) return;
      pfsObs = new MutationObserver(pfsReport);
      pfsObs.observe(document.documentElement, {attributes: true, attributeFilter: ['data-provr-pfs-doc', 'data-provr-pfs'], subtree: true});
    } catch (e) {}
  };
  document.addEventListener('fullscreenchange', pfsReport, true);
  document.addEventListener('webkitfullscreenchange', pfsReport, true);
  document.addEventListener('DOMContentLoaded', () => { pfsWatch(); pfsReport(); }, true);
  window.addEventListener('provr-pfs-change', pfsReport);
  pfsWatch();
  setInterval(pfsReport, 400);
  pfsReport();
} catch (e) {}

try {
  if (contextBridge && typeof contextBridge.executeInMainWorld === 'function'){
    contextBridge.executeInMainWorld({func: installWindowFullscreen});
    contextBridge.executeInMainWorld({func: patchGuest});
    contextBridge.executeInMainWorld({func: addFullscreenExit});
    contextBridge.executeInMainWorld({func: addDwellHud});
  } else if (webFrame && webFrame.executeJavaScript){
    webFrame.executeJavaScript('(' + installWindowFullscreen.toString() + ')();');
    webFrame.executeJavaScript('(' + patchGuest.toString() + ')();');
    webFrame.executeJavaScript('(' + addFullscreenExit.toString() + ')();');
    webFrame.executeJavaScript('(' + addDwellHud.toString() + ')();');
  }
} catch (e) {
  try {
    if (webFrame && webFrame.executeJavaScript){
      webFrame.executeJavaScript('(' + patchGuest.toString() + ')();');
      webFrame.executeJavaScript('(' + addFullscreenExit.toString() + ')();');
      webFrame.executeJavaScript('(' + addDwellHud.toString() + ')();');
    }
  } catch (e2) {}
}

function patchGuest(){
  try {
    const ua = navigator.userAgent || '';
    const m = ua.match(/Chrome\/(\d+)(?:\.(\d+)\.(\d+)\.(\d+))?/);
    const major = m ? m[1] : '130';
    const full = m && m[2] ? (m[1] + '.' + m[2] + '.' + m[3] + '.' + m[4]) : (major + '.0.0.0');
    const brands = [
      {brand: 'Google Chrome', version: major},
      {brand: 'Chromium', version: major},
      {brand: 'Not:A-Brand', version: '24'}
    ];
    const fullList = [
      {brand: 'Google Chrome', version: full},
      {brand: 'Chromium', version: full},
      {brand: 'Not:A-Brand', version: '24.0.0.0'}
    ];
    const uad = {
      brands: brands.map(b => ({brand: b.brand, version: b.version})),
      mobile: false,
      platform: 'Windows',
      getHighEntropyValues(hints){
        return Promise.resolve({
          architecture: 'x86', bitness: '64', brands: brands.map(b => ({brand: b.brand, version: b.version})),
          formFactors: ['Desktop'], fullVersionList: fullList.map(b => ({brand: b.brand, version: b.version})),
          mobile: false, model: '', platform: 'Windows', platformVersion: '10.0.0', uaFullVersion: full, wow64: false
        });
      },
      toJSON(){ return {brands: brands.map(b => ({brand: b.brand, version: b.version})), mobile: false, platform: 'Windows'}; }
    };
    try { Object.defineProperty(Navigator.prototype, 'userAgentData', {get(){ return uad; }, configurable: true}); } catch (e) {}
    try { Object.defineProperty(navigator, 'userAgentData', {get(){ return uad; }, configurable: true}); } catch (e) {}

    const ch = window.chrome || {};
    if (!ch.app) ch.app = {
      isInstalled: false,
      InstallState: {DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed'},
      RunningState: {CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running'},
      getDetails(){ return null; },
      getIsInstalled(){ return false; }
    };
    if (!ch.csi) ch.csi = function(){
      const t = (performance && performance.timing) || {};
      return {onloadT: t.domContentLoadedEventEnd || 0, pageT: performance.now(), startE: t.navigationStart || 0, tran: 15};
    };
    if (!ch.loadTimes) ch.loadTimes = function(){
      return {commitLoadTime: 0, connectionInfo: 'h2', finishDocumentLoadTime: 0, finishLoadTime: 0, firstPaintAfterLoadTime: 0, firstPaintTime: 0, navigationType: 'Other', npnNegotiatedProtocol: 'h2', wasAlternateProtocolAvailable: false, wasFetchedViaSpdy: true, wasNpnNegotiated: true};
    };
    try { window.chrome = ch; } catch (e) {}
  } catch (e) {}
}
