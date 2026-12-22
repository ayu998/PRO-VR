"""Assemble the public website folder for Netlify (netlify-site/).

    python tools/windows/make_netlify_site.py

Copies ONLY the files visitors need into netlify-site/ :
    index.html        the web app + download card
    download.html     the download / install page
    cast.html         PS5 cast helper page
    download/Pro-VR-Setup.exe   the Windows installer
    download/Pro-VR-Android.apk the Android app (included when it has been built)

Never copied (kept private): electron/ (incl. electron/user-data logins), electron-runtime/, tools/,
README.md, index.backup.html, Start-Pro-VR-Laptop.bat, the netlify-site/ folder itself.

Drag the netlify-site folder onto https://app.netlify.com/drop to publish.
"""
import os
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(os.path.dirname(HERE))
SITE = os.path.join(PROJ, "netlify-site")
PAGES = ("index.html", "download.html", "cast.html")
INSTALLER = os.path.join(PROJ, "download", "Pro-VR-Setup.exe")
APK = os.path.join(PROJ, "download", "Pro-VR-Android.apk")


def sync(verbose=True):
    if not os.path.isfile(INSTALLER):
        raise SystemExit("missing " + INSTALLER + " - run build_windows_app.py first")
    os.makedirs(os.path.join(SITE, "download"), exist_ok=True)
    for name in PAGES:
        src = os.path.join(PROJ, name)
        if os.path.isfile(src):
            shutil.copy2(src, os.path.join(SITE, name))
            if verbose:
                print("  %s (%.1f KB)" % (name, os.path.getsize(src) / 1024.0))
    # drop installers from older names so the site never serves a stale exe
    for legacy in ("SK-Vision-Setup.exe",):
        p = os.path.join(SITE, "download", legacy)
        if os.path.isfile(p):
            os.remove(p)
    dst_exe = os.path.join(SITE, "download", "Pro-VR-Setup.exe")
    shutil.copy2(INSTALLER, dst_exe)
    if verbose:
        print("  download/Pro-VR-Setup.exe (%.1f MB)" % (os.path.getsize(dst_exe) / 1048576.0))
    dst_apk = os.path.join(SITE, "download", "Pro-VR-Android.apk")
    if os.path.isfile(APK):
        shutil.copy2(APK, dst_apk)
        if verbose:
            print("  download/Pro-VR-Android.apk (%.2f MB)" % (os.path.getsize(dst_apk) / 1048576.0))
    else:
        if os.path.isfile(dst_apk):
            os.remove(dst_apk)
        if verbose:
            print("  (no Android APK yet - run tools/android/build_android_app.py to add it)")
    if verbose:
        print("netlify-site ready:", SITE)
    return SITE


if __name__ == "__main__":
    sync()
