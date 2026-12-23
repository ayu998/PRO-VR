package com.provr.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pro VR for Android.
 *
 * A tiny, dependency-free WebView shell around the single-file Pro VR app (assets/index.html).
 * The page is served from a virtual https origin (appassets.androidplatform.net) through
 * shouldInterceptRequest so localStorage, ES modules, import maps and getUserMedia all behave
 * exactly like on the web. External links are handed to the real installed apps (YouTube, Brave,
 * Chrome...) through ACTION_VIEW / intent:// — the same hand-off the mobile web version uses.
 */
public class MainActivity extends Activity {
    private static final String TAG = "ProVR";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html?mode=phone";
    private static final String VER = "1.0.7";
    private static final int REQ_PERMS = 41;
    private static final long LOAD_WATCHDOG_MS = 25000;

    private WebView web;
    private FrameLayout root;
    private ProVrChrome chrome;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private PermissionRequest pendingPermissionRequest;
    private String[] pendingPermissionResources;
    private long pendingPermissionAt = 0;

    /* on-screen diagnostics: the Start screen / Menu shows this line (via ProvrApp.info()), so a single
       screenshot tells us which WebView / permission / load step failed on a phone we cannot debug directly. */
    private volatile int chromeVer = 0;
    private volatile long pageStartMs = 0;
    private volatile long pageLoadMs = -1;
    private volatile String loadError = "";
    private volatile String missingAsset = "";
    private volatile String lastPerm = "not asked";
    private volatile String consoleErr = "";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable loadWatchdog = new Runnable() {
        @Override
        public void run() {
            if (pageLoadMs >= 0 || isFinishing() || isDestroyed()) return;
            long secs = pageStartMs > 0 ? (SystemClock.elapsedRealtime() - pageStartMs) / 1000 : 0;
            loadError = "page did not finish loading in " + secs + "s";
            Log.e(TAG, "Load watchdog: " + loadError + " | " + diag());
            try {
                if (web != null) web.stopLoading();
            } catch (Exception ignored) {
            }
            showNativeError("Pro VR is taking too long to load",
                    "The app page did not finish loading after " + secs + " seconds.\n\n" + diag()
                            + "\n\nCheck your internet connection, then tap Retry. If it keeps happening, update \"Android System WebView\" and Chrome from the Play Store.");
        }
    };

    /* window.open() from the page goes to the real installed app / browser instead of spawning a popup */
    private static final String PATCH_JS =
        "(function(){try{" +
        "if(window.__provrOpenPatched)return;window.__provrOpenPatched=1;" +
        "var orig=window.open;" +
        "window.open=function(u){" +
        "try{if(u&&window.ProvrApp&&window.ProvrApp.openExternal){" +
        "window.ProvrApp.openExternal(String(u));" +
        "return {closed:false,opener:null,focus:function(){},close:function(){}};" +
        "}}catch(e){}" +
        "return orig.apply(window,arguments);};" +
        "}catch(e){}})();";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        try {
            web = new WebView(this);
        } catch (Throwable t) {
            // Android System WebView missing / disabled / broken (common after debloating or on some ROMs)
            Log.e(TAG, "WebView unavailable", t);
            showNativeError("Pro VR needs Android System WebView",
                    "Android System WebView is missing, disabled or broken on this phone, so the app cannot show its page.\n\nOpen the Play Store, search \"Android System WebView\" and \"Chrome\", update / enable them, then tap Retry.\n\nDetails: "
                            + t.getClass().getSimpleName() + ": " + t.getMessage());
            return;
        }
        web.setBackgroundColor(Color.BLACK);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        hideSystemBars();

        WebView.setWebContentsDebuggingEnabled(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        String ua = s.getUserAgentString();
        if (ua != null) {
            Matcher cm = Pattern.compile("Chrome/(\\d+)").matcher(ua);
            if (cm.find()) {
                try {
                    chromeVer = Integer.parseInt(cm.group(1));
                } catch (Exception ignored) {
                }
            }
            ua = ua.replace("; wv", "").replaceAll("Version/\\d+(\\.\\d+)*\\s*", "").trim();
            s.setUserAgentString(ua + " ProVRApp/" + VER);
        }

        web.addJavascriptInterface(new Bridge(), "ProvrApp");
        web.setWebViewClient(new ProVrClient());
        chrome = new ProVrChrome();
        web.setWebChromeClient(chrome);
        Log.d(TAG, "Pro VR " + VER + " starting | " + diag());
        web.loadUrl(START_URL);
        /* Permissions are NOT requested here: the WebView asks for the camera only when the page calls
           getUserMedia (Start / Room), and handlePermissionRequest() then requests Android's camera permission. */
    }

    /* Short diagnostics line shown on the Start screen and in the Menu (also logged to logcat as ProVR). */
    private String permWord(String perm) {
        try {
            return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED ? "allowed" : "not allowed";
        } catch (Exception e) {
            return "unknown";
        }
    }

    private String diag() {
        StringBuilder b = new StringBuilder();
        b.append("Pro VR ").append(VER);
        b.append(" · WebView Chromium ").append(chromeVer > 0 ? String.valueOf(chromeVer) : "unknown");
        b.append(" · Camera ").append(permWord(Manifest.permission.CAMERA));
        b.append(" · Mic ").append(permWord(Manifest.permission.RECORD_AUDIO));
        if (pageLoadMs >= 0) b.append(" · page loaded in ").append(pageLoadMs).append(" ms");
        else if (loadError != null && !loadError.isEmpty()) b.append(" · page FAILED: ").append(loadError);
        else b.append(" · page loading");
        if (missingAsset != null && !missingAsset.isEmpty()) b.append(" · missing asset: ").append(missingAsset);
        if (lastPerm != null && !lastPerm.isEmpty() && !"not asked".equals(lastPerm)) b.append(" · camera dialog: ").append(lastPerm);
        if (consoleErr != null && !consoleErr.isEmpty()) b.append(" · console: ").append(consoleErr);
        return b.toString();
    }

    /* ---------- virtual https origin: assets/index.html ---------- */

    private static String mimeOf(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".html") || n.endsWith(".htm")) return "text/html";
        if (n.endsWith(".js") || n.endsWith(".mjs")) return "application/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".ico")) return "image/x-icon";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".woff")) return "font/woff";
        return "application/octet-stream";
    }

    private class ProVrClient extends WebViewClient {
        private WebResourceResponse assetResponse(String asset) {
            try {
                /* Virtual responses replace real network responses (also for the CDN URLs of the bundled three.js engine),
                   so they must carry CORS + no-store headers themselves: ES modules are fetched in CORS mode and an
                   updated APK must never be shadowed by a cached old index.html. */
                Map<String, String> headers = new HashMap<>();
                headers.put("Access-Control-Allow-Origin", "*");
                headers.put("Cache-Control", "no-store");
                return new WebResourceResponse(mimeOf(asset), "UTF-8", 200, "OK", headers, getAssets().open(asset));
            } catch (IOException e) {
                missingAsset = asset + " (" + e.getClass().getSimpleName() + ")";
                Log.e(TAG, "Missing bundled asset: " + asset, e);
                return null;
            }
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return null;
            String host = u.getHost();
            /* bundled copy of the pinned three.js engine (import map in index.html still points at the CDN URL):
               the APK starts even when cdn.jsdelivr.net is slow / blocked. MediaPipe etc. still load from the network. */
            if ("cdn.jsdelivr.net".equals(host)) {
                String p = u.getPath();
                if ("/npm/three@0.160.0/build/three.module.js".equals(p)) return assetResponse("vendor/three.module.min.js");
                if ("/npm/three@0.160.0/examples/jsm/renderers/CSS3DRenderer.js".equals(p)) return assetResponse("vendor/CSS3DRenderer.js");
                return null;
            }
            if (HOST.equals(host)) {
                String path = u.getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
                String asset = path.startsWith("/") ? path.substring(1) : path;
                WebResourceResponse r = assetResponse(asset);
                if (r != null) return r;
                if (missingAsset == null || missingAsset.isEmpty()) missingAsset = asset + " (not found)";
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", headers,
                        new ByteArrayInputStream(new byte[0]));
            }
            return null;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            Log.d(TAG, "onPageStarted: " + url);
            try {
                Uri u = Uri.parse(url);
                if (HOST.equals(u.getHost())) {
                    pageStartMs = SystemClock.elapsedRealtime();
                    pageLoadMs = -1;
                    loadError = "";
                    ui.removeCallbacks(loadWatchdog);
                    ui.postDelayed(loadWatchdog, LOAD_WATCHDOG_MS);
                }
            } catch (Exception ignored) {
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            ui.removeCallbacks(loadWatchdog);
            try {
                Uri u = Uri.parse(url);
                if (pageLoadMs < 0 && pageStartMs > 0 && HOST.equals(u.getHost())) {
                    pageLoadMs = SystemClock.elapsedRealtime() - pageStartMs;
                }
            } catch (Exception ignored) {
            }
            Log.d(TAG, "onPageFinished: " + url + " (" + pageLoadMs + " ms)");
            /* window.open() from the page is handed to the real installed app / browser */
            view.evaluateJavascript(PATCH_JS, null);
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
            if (request == null || !request.isForMainFrame() || errorResponse == null) return;
            int status = errorResponse.getStatusCode();
            if (status < 400) return;
            loadError = "HTTP " + status + " " + errorResponse.getReasonPhrase();
            Log.e(TAG, "Main page HTTP error: " + loadError + " url=" + request.getUrl());
            ui.removeCallbacks(loadWatchdog);
            showNativeError("Pro VR could not load",
                    "The built-in app page could not be opened (" + loadError + ").\n\n" + diag()
                            + "\n\nReinstall the app. If the problem continues, send this text to support.");
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request != null && request.isForMainFrame()) {
                String d = error == null ? "" : error.getDescription() + " (" + error.getErrorCode() + ")";
                loadError = d;
                Log.w(TAG, "Main page load error: " + d + " url=" + request.getUrl());
                ui.removeCallbacks(loadWatchdog);
                showNativeError("Pro VR could not load", "The page failed to load: " + d + "\n\n" + diag()
                        + "\n\nCheck your internet connection and tap Retry.");
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // low-memory phones can kill the WebView renderer: rebuild the screen instead of crashing the app
            Log.w(TAG, "WebView renderer gone (crashed=" + (detail != null && detail.didCrash()) + ") — restarting");
            ui.removeCallbacks(loadWatchdog);
            web = null;
            try {
                if (root != null && view != null) root.removeView(view);
            } catch (Exception ignored) {
            }
            try {
                if (view != null) view.destroy();
            } catch (Exception ignored) {
            }
            if (!isFinishing() && !isDestroyed()) recreate();
            return true;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return false;
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
            if (HOST.equals(u.getHost())) return false;
            if ("intent".equals(scheme)) {
                launchIntentUrl(u.toString());
                return true;
            }
            if ("http".equals(scheme) || "https".equals(scheme)) {
                /* top-level navigation: leave the app and let the real browser / installed app handle it.
                   sub-frames (YouTube embeds etc.) keep loading inside the page */
                if (!request.isForMainFrame()) return false;
                launchExternalUrl(u.toString());
                return true;
            }
            if ("about".equals(scheme) || "data".equals(scheme) || "blob".equals(scheme) || "javascript".equals(scheme)) {
                return false;
            }
            launchExternalUrl(u.toString());
            return true;
        }
    }

    /* ---------- chrome: camera / mic permission, geolocation, fullscreen video, dialogs ---------- */

    private class ProVrChrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(() -> handlePermissionRequest(request));
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            callback.invoke(origin, true, false);
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage m) {
            Log.d(TAG, m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
            try {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    String t = m.message() == null ? "" : m.message().replace('\n', ' ').trim();
                    if (t.length() > 140) t = t.substring(0, 140) + "…";
                    if (!t.isEmpty()) consoleErr = t;
                }
            } catch (Exception ignored) {
            }
            return true;
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) {
                callback.onCustomViewHidden();
                return;
            }
            customView = view;
            customViewCallback = callback;
            root.addView(view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.setVisibility(View.GONE);
            hideSystemBars();
        }

        @Override
        public void onHideCustomView() {
            if (customView == null) return;
            root.removeView(customView);
            customView = null;
            web.setVisibility(View.VISIBLE);
            if (customViewCallback != null) {
                try {
                    customViewCallback.onCustomViewHidden();
                } catch (Exception ignored) {
                }
                customViewCallback = null;
            }
            hideSystemBars();
        }
    }

    /* ---------- native fallback screen (WebView missing / main page failed to load) ---------- */

    private void showNativeError(String title, String detail) {
        try {
            float d = getResources().getDisplayMetrics().density;
            int pad = Math.round(22 * d);
            ScrollView sv = new ScrollView(this);
            sv.setBackgroundColor(Color.BLACK);
            sv.setFillViewport(true);
            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setGravity(Gravity.CENTER);
            box.setPadding(pad, pad, pad, pad);

            TextView tv = new TextView(this);
            tv.setTextColor(Color.WHITE);
            tv.setTextSize(16);
            tv.setLineSpacing(0, 1.2f);
            tv.setText(title + "\n\n" + detail);
            box.addView(tv);

            Button retry = new Button(this);
            retry.setText("Retry");
            retry.setAllCaps(false);
            retry.setOnClickListener(v -> recreate());
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.topMargin = pad;
            box.addView(retry, lp);

            sv.addView(box, new ScrollView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            setContentView(sv);
            hideSystemBars();
        } catch (Throwable ignored) {
        }
    }

    /* Called on the UI thread when the page calls getUserMedia() (Start / Room buttons). Android's own
       camera/mic permission is requested only here — never at app launch — and the WebView request is granted
       or denied when the user answers that dialog. */
    private void handlePermissionRequest(PermissionRequest request) {
        if (request == null) return;
        boolean needCam = false, needMic = false;
        String[] resources = request.getResources();
        if (resources != null) {
            for (String r : resources) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needCam = true;
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) needMic = true;
            }
        }
        boolean camOK = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        boolean micOK = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        List<String> missing = new ArrayList<>();
        if (needCam && !camOK) missing.add(Manifest.permission.CAMERA);
        if (needMic && !micOK) missing.add(Manifest.permission.RECORD_AUDIO);
        if (missing.isEmpty()) {
            boolean grant = (!needCam || camOK) && (!needMic || micOK);
            lastPerm = (needCam ? "camera " : "") + (needMic ? "mic " : "") + (grant ? "granted" : "denied");
            Log.d(TAG, "WebView permission request -> " + lastPerm);
            try {
                if (grant) request.grant(resources);
                else request.deny();
            } catch (Exception ignored) {
            }
            return;
        }
        long now = SystemClock.elapsedRealtime();
        if (pendingPermissionRequest != null && now - pendingPermissionAt < 45000) {
            /* an Android permission dialog from a previous request is still open: decline this duplicate
               instead of stacking dialogs (the page retries once the first one is answered) */
            lastPerm = "busy (dialog already open)";
            try {
                request.deny();
            } catch (Exception ignored) {
            }
            return;
        }
        if (pendingPermissionRequest != null) {
            try {
                pendingPermissionRequest.deny();
            } catch (Exception ignored) {
            }
        }
        pendingPermissionRequest = request;
        pendingPermissionResources = resources;
        pendingPermissionAt = now;
        lastPerm = "asking " + (needCam ? "camera " : "") + (needMic ? "mic " : "");
        Log.d(TAG, "Requesting Android permission(s): " + missing + " | " + diag());
        try {
            requestPermissions(missing.toArray(new String[0]), REQ_PERMS);
        } catch (Exception e) {
            Log.e(TAG, "requestPermissions failed", e);
            pendingPermissionRequest = null;
            pendingPermissionResources = null;
            lastPerm = "request failed: " + e.getClass().getSimpleName();
            try {
                request.deny();
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_PERMS) return;
        PermissionRequest req = pendingPermissionRequest;
        String[] res = pendingPermissionResources;
        pendingPermissionRequest = null;
        pendingPermissionResources = null;
        boolean needCam = false, needMic = false;
        if (res != null) {
            for (String r : res) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) needCam = true;
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) needMic = true;
            }
        }
        boolean camOK = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        boolean micOK = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean ok = (!needCam || camOK) && (!needMic || micOK);
        lastPerm = (needCam ? "camera " : "") + (needMic ? "mic " : "") + (ok ? "allowed" : "denied");
        Log.d(TAG, "Android permission result -> " + lastPerm + " (webview request " + (req != null ? "pending)" : "gone)") + " | " + diag());
        if (req != null && res != null) {
            try {
                if (ok) req.grant(res);
                else req.deny();
            } catch (Exception ignored) {
            }
        }
        if (needCam) notifyPermResult(ok, camOK);
    }

    /* Tell the page's JS about the camera permission answer (it may already have fallen back to Space
       while the dialog was open, and can then switch to the Room camera right away). */
    private void notifyPermResult(final boolean ok, final boolean camOK) {
        final WebView v = web;
        if (v == null) return;
        final String js = "window.__provrPermResult&&window.__provrPermResult(" + (ok ? "true" : "false") + "," + (camOK ? "true" : "false") + ")";
        runOnUiThread(() -> {
            try {
                v.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    /* ---------- handing links to the real installed apps ---------- */

    private void launchExternalUrl(String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(i);
        } catch (Exception e) {
            Toast.makeText(this, "No app found to open this link", Toast.LENGTH_SHORT).show();
        }
    }

    private void launchIntentUrl(String url) {
        Intent parsed = null;
        try {
            parsed = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
        } catch (Exception e) {
            Log.w(TAG, "Bad intent url: " + e.getMessage());
        }
        if (parsed != null) {
            try {
                parsed.addCategory(Intent.CATEGORY_BROWSABLE);
                parsed.setComponent(null);
                parsed.setSelector(null);
                startActivity(parsed);
                return;
            } catch (Exception e) {
                String fallback = null;
                try {
                    fallback = parsed.getStringExtra("browser_fallback_url");
                } catch (Exception ignored) {
                }
                if (fallback != null && !fallback.isEmpty()) {
                    launchExternalUrl(fallback);
                    return;
                }
            }
        }
        Toast.makeText(this, "No app found to open this link", Toast.LENGTH_SHORT).show();
    }

    private class Bridge {
        @JavascriptInterface
        public boolean isApp() {
            return true;
        }

        @JavascriptInterface
        public String version() {
            return VER;
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            if (url == null) return;
            final String u = url.trim();
            if (u.isEmpty()) return;
            runOnUiThread(() -> {
                if (u.startsWith("intent://")) launchIntentUrl(u);
                else launchExternalUrl(u);
            });
        }

        /* Diagnostics line (app version, WebView Chromium, camera permission, page load time, last errors). */
        @JavascriptInterface
        public String info() {
            return diag();
        }
    }

    /* ---------- immersive fullscreen + lifecycle ---------- */

    private void hideSystemBars() {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    public void onBackPressed() {
        if (customView != null && chrome != null) {
            chrome.onHideCustomView();
            return;
        }
        if (web != null && web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        try {
            if (web != null) web.onPause();
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        try {
            if (web != null) {
                web.onResume();
                /* if a fullscreen-video callback ever left the WebView hidden without a custom view, restore it */
                if (customView == null && web.getVisibility() != View.VISIBLE) web.setVisibility(View.VISIBLE);
            }
        } catch (Exception ignored) {
        }
        hideSystemBars();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacks(loadWatchdog);
        if (pendingPermissionRequest != null) {
            try {
                pendingPermissionRequest.deny();
            } catch (Exception ignored) {
            }
            pendingPermissionRequest = null;
            pendingPermissionResources = null;
        }
        if (web != null) {
            try {
                if (root != null) root.removeView(web);
                web.destroy();
            } catch (Exception ignored) {
            }
            web = null;
        }
        super.onDestroy();
    }
}
