"""Build the Pro VR Android APK (signed, sideload-ready, no Android Studio / Gradle needed).

    python tools/android/build_android_app.py

Uses the local toolchain under tools/android/toolchain/ :
    jdk17-x/jdk-*/bin/{java,javac,keytool}                               (Temurin JDK 17)
    build-tools_r34-x/android-14/{aapt2.exe,zipalign.exe,lib/d8.jar,lib/apksigner.jar}
    platform-34-x/android-34/android.jar

What it does:
    1. copies index.html into android/assets/index.html (the WebView loads it from a virtual https origin)
    2. regenerates the launcher icons (tools/android/make_android_icons.py)
    3. aapt2 compile + link -> base APK with resources + assets
    4. javac + d8 -> classes.dex -> added to the APK
    5. zipalign + apksigner (self-signed release key in android/keystore/) -> download/Pro-VR-Android.apk
    6. refreshes netlify-site/ (tools/windows/make_netlify_site.py)

The keystore is private (never copied to netlify-site/). Keep it: future APK updates must be signed
with the same key so Android lets them install over the old version.
"""
import glob
import hashlib
import os
import shutil
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(os.path.dirname(HERE))
ANDROID = os.path.join(PROJ, "android")
TOOLCHAIN = os.path.join(HERE, "toolchain")
BUILD = os.path.join(ANDROID, "build")
DOWNLOAD = os.path.join(PROJ, "download")
OUT_APK = os.path.join(DOWNLOAD, "Pro-VR-Android.apk")
KEYSTORE = os.path.join(ANDROID, "keystore", "provr-release.keystore")
KS_ALIAS = "provr"
KS_PASS = "provr-release-2026"
VERSION_NAME = "1.0.6"


def die(msg):
    raise SystemExit("ERROR: " + msg)


def first_dir(pattern):
    hits = [p for p in glob.glob(pattern) if os.path.isdir(p)]
    if not hits:
        die("not found: " + pattern)
    return sorted(hits)[0]


def run(cmd, cwd=None, env=None, quiet=False):
    if not quiet:
        print("  $", " ".join('"%s"' % c if " " in str(c) else str(c) for c in cmd))
    p = subprocess.run(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if p.returncode != 0:
        print(p.stdout)
        die("command failed (%d): %s" % (p.returncode, cmd[0]))
    return p.stdout


def main():
    jdk = first_dir(os.path.join(TOOLCHAIN, "jdk17-x", "jdk-*"))
    java = os.path.join(jdk, "bin", "java.exe")
    javac = os.path.join(jdk, "bin", "javac.exe")
    keytool = os.path.join(jdk, "bin", "keytool.exe")
    bt = first_dir(os.path.join(TOOLCHAIN, "build-tools_r34-x", "android-*"))
    aapt2 = os.path.join(bt, "aapt2.exe")
    zipalign = os.path.join(bt, "zipalign.exe")
    d8_jar = os.path.join(bt, "lib", "d8.jar")
    apksigner_jar = os.path.join(bt, "lib", "apksigner.jar")
    android_jar = os.path.join(first_dir(os.path.join(TOOLCHAIN, "platform-34-x", "android-*")), "android.jar")
    for f in (java, javac, keytool, aapt2, zipalign, d8_jar, apksigner_jar, android_jar):
        if not os.path.isfile(f):
            die("missing toolchain file: " + f)

    env = dict(os.environ)
    env["JAVA_HOME"] = jdk
    env["PATH"] = os.path.join(jdk, "bin") + os.pathsep + bt + os.pathsep + env.get("PATH", "")

    print("[1/6] assets")
    assets = os.path.join(ANDROID, "assets")
    os.makedirs(assets, exist_ok=True)
    for name in ("index.html",):
        src = os.path.join(PROJ, name)
        if not os.path.isfile(src):
            die("missing " + src)
        shutil.copy2(src, os.path.join(assets, name))
        print("  %s (%.1f KB)" % (name, os.path.getsize(src) / 1024.0))
    # bundled copies of the pinned three.js engine (served by MainActivity for the CDN URL, so the APK starts offline too)
    for name in ("vendor/three.module.min.js", "vendor/CSS3DRenderer.js", "vendor/LICENSE-three.txt"):
        p = os.path.join(assets, name)
        if not os.path.isfile(p):
            die("missing " + p)
        print("  %s (%.1f KB)" % (name, os.path.getsize(p) / 1024.0))

    print("[2/6] icons")
    run([sys.executable, os.path.join(HERE, "make_android_icons.py")], cwd=PROJ, env=env)

    if os.path.isdir(BUILD):
        shutil.rmtree(BUILD)
    os.makedirs(os.path.join(BUILD, "gen"), exist_ok=True)
    os.makedirs(os.path.join(BUILD, "classes"), exist_ok=True)
    os.makedirs(os.path.join(BUILD, "dex"), exist_ok=True)
    os.makedirs(DOWNLOAD, exist_ok=True)

    print("[3/6] resources (aapt2)")
    res_zip = os.path.join(BUILD, "res.zip")
    run([aapt2, "compile", "--dir", os.path.join(ANDROID, "res"), "-o", res_zip], cwd=ANDROID, env=env)
    base_apk = os.path.join(BUILD, "base.apk")
    run([
        aapt2, "link",
        "-o", base_apk,
        "-I", android_jar,
        "--manifest", os.path.join(ANDROID, "AndroidManifest.xml"),
        "-A", assets,
        "--java", os.path.join(BUILD, "gen"),
        "--auto-add-overlay",
        res_zip,
    ], cwd=ANDROID, env=env)

    print("[4/6] java + dex")
    r_java = os.path.join(BUILD, "gen", "com", "provr", "app", "R.java")
    main_java = os.path.join(ANDROID, "java", "com", "provr", "app", "MainActivity.java")
    run([
        javac, "-encoding", "UTF-8", "-source", "8", "-target", "8", "-Xlint:-options",
        "-classpath", android_jar, "-d", os.path.join(BUILD, "classes"), r_java, main_java,
    ], cwd=ANDROID, env=env)
    classes = []
    for root, _dirs, files in os.walk(os.path.join(BUILD, "classes")):
        for fn in files:
            if fn.endswith(".class"):
                classes.append(os.path.join(root, fn))
    run([
        java, "-cp", d8_jar, "com.android.tools.r8.D8",
        "--release", "--min-api", "24", "--lib", android_jar,
        "--output", os.path.join(BUILD, "dex"),
    ] + classes, cwd=ANDROID, env=env)
    dex = os.path.join(BUILD, "dex", "classes.dex")
    if not os.path.isfile(dex):
        die("d8 did not produce classes.dex")
    unaligned = os.path.join(BUILD, "unaligned.apk")
    shutil.copy2(base_apk, unaligned)
    with zipfile.ZipFile(unaligned, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(dex, "classes.dex")

    print("[5/6] align + sign")
    aligned = os.path.join(BUILD, "aligned.apk")
    run([zipalign, "-f", "-p", "4", unaligned, aligned], cwd=ANDROID, env=env)
    os.makedirs(os.path.dirname(KEYSTORE), exist_ok=True)
    if not os.path.isfile(KEYSTORE):
        print("  creating release keystore:", KEYSTORE)
        run([
            keytool, "-genkeypair", "-keystore", KEYSTORE, "-storetype", "PKCS12",
            "-alias", KS_ALIAS, "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
            "-storepass", KS_PASS, "-keypass", KS_PASS,
            "-dname", "CN=Pro VR, OU=Pro VR, O=Pro VR, L=Kochi, ST=Kerala, C=IN",
        ], cwd=ANDROID, env=env)
    tmp_out = os.path.join(BUILD, "Pro-VR-Android.apk")
    run([
        java, "-jar", apksigner_jar, "sign",
        "--ks", KEYSTORE, "--ks-key-alias", KS_ALIAS,
        "--ks-pass", "pass:" + KS_PASS, "--key-pass", "pass:" + KS_PASS,
        "--out", tmp_out, aligned,
    ], cwd=ANDROID, env=env)
    shutil.copy2(tmp_out, OUT_APK)

    print("[6/6] verify")
    v = run([java, "-jar", apksigner_jar, "verify", "--verbose", "--print-certs", OUT_APK], cwd=ANDROID, env=env, quiet=True)
    for line in v.splitlines():
        if line.startswith(("Verifies", "Verified using", "Signer #1 certificate DN", "Signer #1 certificate SHA-256")):
            print("  " + line.strip())
    badging = run([aapt2, "dump", "badging", OUT_APK], cwd=ANDROID, env=env, quiet=True)
    for line in badging.splitlines():
        if line.startswith(("package:", "sdkVersion:", "targetSdkVersion:", "application-label:", "application-icon-640:", "launchable-activity:", "uses-permission:")):
            print("  " + line.strip())

    size = os.path.getsize(OUT_APK)
    sha = hashlib.sha256(open(OUT_APK, "rb").read()).hexdigest()
    print("\nAPK: %s  (%.2f MB, %d bytes)" % (OUT_APK, size / 1048576.0, size))
    print("SHA-256:", sha)

    # refresh the public website folder (index.html, download.html, exe + apk)
    sys.path.insert(0, os.path.join(PROJ, "tools", "windows"))
    import make_netlify_site
    make_netlify_site.sync()


if __name__ == "__main__":
    main()
