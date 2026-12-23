"""Build the downloadable Windows app (Pro VR Setup.exe) from this project.

    python tools/windows/build_windows_app.py

What it does
  1. copies electron-runtime + this project's app files into a "Pro VR" app folder
     (resources/app/package.json + main.js + preload.js + guest-preload.js + voice.ps1 + icon + index.html + cast.html)
  2. renames electron.exe -> Pro VR.exe and (if tools/windows/rcedit-x64.exe exists) stamps the icon + version info
  3. zips the folder into payload.zip
  4. compiles the tiny C# installer (Installer.cs, embeds payload.zip + Uninstall.exe) with Windows' built-in csc.exe
  5. writes download/Pro-VR-Setup.exe

Requirements: Windows, Python 3, .NET Framework 4 csc.exe (built into Windows 10/11), electron-runtime/ in the project.
No Node.js / npm / admin rights needed.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(os.path.dirname(HERE))
RUNTIME = os.path.join(PROJ, "electron-runtime")
ELECTRON_DIR = os.path.join(PROJ, "electron")
OUT_DIR = os.path.join(PROJ, "download")
APP_NAME = "Pro VR"
VERSION = "1.0.8"
CSC = r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
RCEDIT = os.path.join(HERE, "rcedit-x64.exe")
ICON = os.path.join(ELECTRON_DIR, "icon.ico")
KEEP_LOCALES = {"en-US.pak", "en-GB.pak", "hi.pak"}
APP_FILES = ["main.js", "preload.js", "guest-preload.js", "voice.ps1", "icon.ico"]


def run(cmd, **kw):
    print(">", " ".join(str(c) for c in cmd)[:200])
    r = subprocess.run(cmd, **kw)
    if r.returncode != 0:
        raise SystemExit("command failed (%d): %s" % (r.returncode, cmd[0]))
    return r


def main():
    if not os.path.isfile(CSC):
        raise SystemExit("csc.exe not found: " + CSC)
    if not os.path.isfile(os.path.join(RUNTIME, "electron.exe")):
        raise SystemExit("electron-runtime/electron.exe not found next to the project")
    if not os.path.isfile(ICON):
        run([sys.executable, os.path.join(HERE, "make_icon.py")])

    t0 = time.time()
    tmp = tempfile.mkdtemp(prefix="skv_build_")
    try:
        appdir = os.path.join(tmp, APP_NAME)
        os.makedirs(appdir)
        res_dir = os.path.join(appdir, "resources")
        os.makedirs(res_dir)

        # 1. runtime (renamed exe, pruned locales/debug log/default_app.asar)
        for name in os.listdir(RUNTIME):
            src = os.path.join(RUNTIME, name)
            low = name.lower()
            if low == "debug.log":
                continue
            if low == "electron.exe":
                shutil.copy2(src, os.path.join(appdir, APP_NAME + ".exe"))
                continue
            if name == "locales" and os.path.isdir(src):
                os.makedirs(os.path.join(appdir, "locales"))
                for f in os.listdir(src):
                    if f in KEEP_LOCALES:
                        shutil.copy2(os.path.join(src, f), os.path.join(appdir, "locales", f))
                continue
            if name == "resources" and os.path.isdir(src):
                for f in os.listdir(src):
                    if f.lower() == "default_app.asar":
                        continue
                    s = os.path.join(src, f)
                    d = os.path.join(res_dir, f)
                    if os.path.isdir(s):
                        shutil.copytree(s, d)
                    else:
                        shutil.copy2(s, d)
                continue
            dst = os.path.join(appdir, name)
            if os.path.isdir(src):
                shutil.copytree(src, dst)
            else:
                shutil.copy2(src, dst)

        # 2. app files in resources/app
        app_res = os.path.join(res_dir, "app")
        os.makedirs(app_res)
        for f in APP_FILES:
            shutil.copy2(os.path.join(ELECTRON_DIR, f), os.path.join(app_res, f))
        for f in ("index.html", "cast.html", "LICENSE"):
            if os.path.isfile(os.path.join(PROJ, f)):
                shutil.copy2(os.path.join(PROJ, f), os.path.join(app_res, f))
        pkg = {
            "name": "sk-vision",
            "productName": APP_NAME,
            "version": VERSION,
            "description": "Pro VR - floating real Brave Search + YouTube screens with camera passthrough, hand tracking and voice.",
            "main": "main.js",
            "author": "Pro VR",
            "license": "MIT",
            "private": True,
        }
        with open(os.path.join(app_res, "package.json"), "w", encoding="utf-8") as fh:
            json.dump(pkg, fh, indent=2)
        print("staged app:", app_res)

        # 3. exe icon + version info
        exe = os.path.join(appdir, APP_NAME + ".exe")
        if os.path.isfile(RCEDIT):
            try:
                run([RCEDIT, exe,
                     "--set-icon", ICON,
                     "--set-file-version", VERSION, "--set-product-version", VERSION,
                     "--set-version-string", "ProductName", APP_NAME,
                     "--set-version-string", "FileDescription", "Pro VR",
                     "--set-version-string", "CompanyName", APP_NAME,
                     "--set-version-string", "LegalCopyright", "Pro VR",
                     "--set-version-string", "OriginalFilename", APP_NAME + ".exe",
                     "--set-version-string", "InternalName", APP_NAME])
            except SystemExit as e:
                print("WARNING: rcedit failed, keeping the default exe icon:", e)
        else:
            print("rcedit not found - keeping default exe icon (window icon still set)")

        # 4. payload.zip (entries rooted at "Pro VR/...")
        payload = os.path.join(tmp, "payload.zip")
        files = []
        total = 0
        for base, dirs, names in os.walk(appdir):
            for n in names:
                full = os.path.join(base, n)
                files.append(full)
                total += os.path.getsize(full)
        print("zipping %d files, %.1f MB …" % (len(files), total / 1048576.0))
        done = 0
        with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED, allowZip64=True, compresslevel=6) as z:
            for i, full in enumerate(files):
                rel = os.path.relpath(full, tmp)
                z.write(full, rel.replace(os.sep, "/"))
                done += os.path.getsize(full)
                if i % 120 == 0:
                    print("  %d/%d (%.0f%%)" % (i, len(files), done * 100.0 / max(1, total)), flush=True)
        print("payload.zip: %.1f MB (%.0fs)" % (os.path.getsize(payload) / 1048576.0, time.time() - t0))

        # 5. compile uninstaller + installer
        uninst = os.path.join(tmp, "Uninstall.exe")
        run([CSC, "/nologo", "/target:winexe", "/optimize+", "/platform:anycpu",
             "/win32icon:" + ICON, "/out:" + uninst, os.path.join(HERE, "Uninstaller.cs")])
        setup_tmp = os.path.join(tmp, "Pro-VR-Setup.exe")
        run([CSC, "/nologo", "/target:winexe", "/optimize+", "/platform:anycpu",
             "/win32icon:" + ICON,
             "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll",
             "/r:System.IO.Compression.dll", "/r:System.IO.Compression.FileSystem.dll",
             "/r:Microsoft.CSharp.dll",
             "/resource:" + payload + ",payload.zip",
             "/resource:" + uninst + ",Uninstall.exe",
             "/out:" + setup_tmp, os.path.join(HERE, "Installer.cs")])

        # 6. publish
        os.makedirs(OUT_DIR, exist_ok=True)
        for legacy in ("SK-Vision-Setup.exe",):
            p = os.path.join(OUT_DIR, legacy)
            if os.path.isfile(p):
                os.remove(p)
        final = os.path.join(OUT_DIR, "Pro-VR-Setup.exe")
        shutil.copy2(setup_tmp, final)
        size_mb = os.path.getsize(final) / 1048576.0
        print("DONE  %s  (%.1f MB, %.0fs total)" % (final, size_mb, time.time() - t0))
        print("size text for index.html/download.html: ~%d MB" % round(size_mb))

        # 7. refresh the public website folder (netlify-site/) with the new build
        sys.path.insert(0, HERE)
        import make_netlify_site
        make_netlify_site.sync()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
