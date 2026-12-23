# Pro VR

Turn your phone or Windows laptop into a VR-style headset — floating YouTube / Brave screens, camera passthrough, hand tracking and voice search.

---

## 📥 How to download the app

### 📱 Android app (APK)
- **Direct download:** [`download/Pro-VR-Android.apk`](download/Pro-VR-Android.apk) (v1.0.8, ~0.45 MB, Android 7.0+)
- **From the website:** [download.html](download.html) → **Pro VR for Android** → **⬇ Download Pro VR for Android (.apk)**
- **GitHub Pages:** https://ayu998.github.io/PRO-VR/download.html

### 💻 Windows app (Setup.exe)
- **Direct download (GitHub Releases):** [`Pro-VR-Setup.exe`](https://github.com/ayu998/PRO-VR/releases/latest/download/Pro-VR-Setup.exe) (~143.5 MB)
- **Releases page:** https://github.com/ayu998/PRO-VR/releases
- **From the website:** [download.html](download.html) → **⬇ Download Pro VR Setup (.exe)**
- Windows 10 / 11 (64-bit), no admin rights needed.

### 🌐 No install (in the browser)
- Open the app in your phone or laptop browser: https://ayu998.github.io/PRO-VR/
- The browser version is the basic version. **Real YouTube (login + feed) and real Brave Search** only work inside the Windows app.

---

## 📱 How to install the Android app

1. Download `Pro-VR-Android.apk` from the link above.
2. On your phone, open the APK from **Files → Downloads**.
3. Android will ask to allow **"Install unknown apps"** → tap **Allow** → **Install** → **Open**.
4. If Play Protect shows a warning, tap **More details → Install anyway**.
5. When the app opens, tap **Start**. If it asks for camera permission, tap **Allow** (the app still runs in the **Space** world if you deny it).
6. If an older Pro VR is already installed, the new APK installs directly over it.

## 💻 How to install the Windows app

1. Download `Pro-VR-Setup.exe`.
2. If your browser says *"isn't commonly downloaded"* → open the download item's **⋯ → Keep**.
3. If Windows shows **"Windows protected your PC"** → click **More info → Run anyway**. (This is a normal warning because the app is not code-signed yet.)
4. The installer installs the app and creates **Pro VR** shortcuts on your Desktop and Start Menu.
5. To uninstall: **Settings → Apps → Pro VR**.

---

## 🎮 How to use the app

### 📱 On your phone / Android

1. Tap **Start** → the translucent **🏠 Main screen** opens (this is your Home screen).
2. Tap a tile — the app opens in the **Main screen's exact place** (same position, size and zoom) while the Main screen waits behind it (it is never deleted or converted):
   - **▶ YouTube** → YouTube window with the welcome video
   - **🦁 Brave** → Brave search window
   - **PS5 cast** → for casting from a Mac / PC
   - If that app is already open (or minimized) → the **same app window** (with its video / cast state) comes back in Main's place, with no duplicate.
3. Minimize the app with **—** or close it with **✕** → the **same Main screen** comes right back to the front, in the same place where you left it. Minimized apps stay in the taskbar — tap one to restore it.
4. Type a website or search in the **search bar** → **Go / Enter** → the Brave app opens in Main's place (or your existing Brave window comes back with the results); the Main screen stays intact.
5. Tap **⌂ Home** to bring the Main screen to the front (apps stay open behind it); use **＋ Main screen** to add more Main screens.
6. In the window header, **— □ ✕** = minimize, maximize / restore, close. Swipe **up / down** with one finger inside the Main screen to scroll its tiles.

**Touch controls**
- **One-finger drag** = move a window
- **Two-finger pinch** = zoom in / out
- **− / +** = make a window smaller / bigger
- **👆 Touch mode** = enlarge the active screen and tap / scroll / type inside it; **Done** goes back
- **↗ Open in Brave** = open in the real YouTube / Brave / Chrome app (phones cannot embed the full website inside a floating window)
- **📸 snapshot · 🔊 sound · 🎤 voice · ☰ Menu** = HUD buttons
- **Back to the Main screen:** touch your middle fingertip to your thumb (keep the index finger down), or **Menu → 🏠 Main screen**

### 💻 On a Windows laptop

1. Tap **Start** → the **🏠 Main screen** opens (this is your Home screen).
2. Click the **▶ YouTube** or **🦁 Brave** tile → the app opens on the wall **next to Main**, and the Main screen stays on the wall as your home screen; if the app is already open, the same app comes to the front (no duplicate).
3. Type something in the **search bar** and press **Enter / Go** → a Brave screen opens on the wall (or your open Brave runs that search); the Main screen stays in place.
4. Top-right **— □ ✕** = minimize, maximize / restore, close. As soon as you minimize or close an app, the **Main screen becomes the active screen again**; restore minimized apps from the Main screen taskbar.
5. **Interact mode:** click inside a window or press **F** → mouse / keyboard / login work inside the real page. **Esc** or **Done** returns to 3D.
6. **Home** key (or **⌂ Home** in the taskbar) → back to the Main screen at any time; open apps stay behind on the wall.
7. **🎥 Room / Space:** press **V** or switch from the menu; allow camera access for Room.
8. **🎤 Voice:** click the mic and speak — "open YouTube lofi songs", "open github.com", "search quantum physics".
9. **✋ Hands:** show your hand in front of the webcam — pinch = click, pinch + drag = move, open palm slide = scroll.

**Keyboard shortcuts:** `Home` Main screen · `F` Interact · `Esc` back · `Space` play/pause · `← →` seek · `Y` new YouTube · `B` new Brave · `M` menu · `R` recenter · `V` room/space · `G` voice · `H` help.

---

## ⚠️ Important notes

- **On phones, the full real YouTube / Brave websites cannot be embedded inside a floating window** (the sites block embedding) — so those windows show the YouTube player / Brave panel, and **↗ Open in Brave** opens the real app. Real in-window websites are available in the **Windows app**.
- **Camera is optional:** if you deny permission or the camera is slow, the app starts right away in the **Space** world. The Room world only runs with a live camera.
- **If the Android app does not run:** update **Android System WebView** and **Chrome** from the Play Store (Android 7.0+ required).
- **Windows warning:** the app is not code-signed, so SmartScreen shows "Unknown publisher" — install with **More info → Run anyway**.
- Your data, camera and mic stay on your phone / PC.
