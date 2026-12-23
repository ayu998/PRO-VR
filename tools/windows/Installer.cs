/* Pro VR Setup — tiny self-extracting installer (compiled by build_windows_app.py with csc.exe)
   - extracts the embedded payload.zip (Electron app with real Brave Search + YouTube) to %LOCALAPPDATA%\Programs\Pro VR
   - creates Desktop + Start Menu shortcuts and an "Apps & features" uninstall entry (no admin rights needed)
   - launches Pro VR afterwards */
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Installer
{
    const string AppName = "Pro VR";
    public const string Version = "1.0.7";
    const string Publisher = "Pro VR";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\ProVR";

    [STAThread]
    static int Main(string[] args)
    {
        bool quiet = false, noLaunch = false;
        foreach (string a in args)
        {
            string al = a.ToLowerInvariant();
            if (al == "/s" || al == "/quiet" || al == "/q") quiet = true;
            if (al == "/nolaunch") noLaunch = true;
        }
        string installDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", AppName);
        if (quiet)
        {
            try { InstallCore(installDir, null, noLaunch); return 0; }
            catch (Exception ex) { Console.Error.WriteLine(ex.ToString()); return 1; }
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        InstallForm form = new InstallForm(installDir, noLaunch);
        Application.Run(form);
        return form.ExitCode;
    }

    /* progress is called from a worker thread: pct 0..100, message */
    public static void InstallCore(string installDir, Action<int, string> progress, bool noLaunch)
    {
        Report(progress, 0, "Preparing…");

        // 1. close a running Pro VR that was started from this install folder (so an update can replace files)
        try
        {
            foreach (Process p in Process.GetProcessesByName(AppName))
            {
                try
                {
                    string path = p.MainModule.FileName;
                    if (path.StartsWith(installDir, StringComparison.OrdinalIgnoreCase))
                    {
                        p.Kill();
                        p.WaitForExit(5000);
                    }
                }
                catch { }
            }
        }
        catch { }
        Thread.Sleep(300);

        // 2. clean old install (user logins live in %APPDATA%\Pro VR and are kept)
        if (Directory.Exists(installDir))
        {
            try { Directory.Delete(installDir, true); }
            catch (Exception ex)
            {
                throw new Exception("Could not replace the old version. Close Pro VR and run setup again.\n" + ex.Message);
            }
        }
        Directory.CreateDirectory(installDir);

        // 3. extract payload.zip (entries start with "Pro VR/") into %LOCALAPPDATA%\Programs
        string parent = Path.GetDirectoryName(installDir);
        Assembly asm = Assembly.GetExecutingAssembly();
        using (Stream zs = asm.GetManifestResourceStream("payload.zip"))
        {
            if (zs == null) throw new Exception("Installer payload is missing.");
            using (ZipArchive zip = new ZipArchive(zs, ZipArchiveMode.Read))
            {
                long total = 0;
                foreach (ZipArchiveEntry e in zip.Entries) total += e.Length;
                long done = 0;
                byte[] buf = new byte[1024 * 1024];
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    string rel = e.FullName.Replace('/', Path.DirectorySeparatorChar);
                    if (!rel.StartsWith(AppName + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;
                    string dest = Path.Combine(parent, rel);
                    if (e.FullName.EndsWith("/")) { Directory.CreateDirectory(dest); continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    using (Stream es = e.Open())
                    using (FileStream fs = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        int n;
                        while ((n = es.Read(buf, 0, buf.Length)) > 0) { fs.Write(buf, 0, n); done += n; }
                    }
                    if (total > 0) Report(progress, (int)(done * 92 / total), "Installing Pro VR…");
                }
            }
        }

        // 4. uninstaller exe + sanity check
        Report(progress, 93, "Creating shortcuts…");
        string uninstExe = Path.Combine(installDir, "Uninstall Pro VR.exe");
        using (Stream us = asm.GetManifestResourceStream("Uninstall.exe"))
        {
            if (us != null)
            {
                using (FileStream fs = new FileStream(uninstExe, FileMode.Create, FileAccess.Write, FileShare.None)) us.CopyTo(fs);
            }
        }
        string appExe = Path.Combine(installDir, "Pro VR.exe");
        if (!File.Exists(appExe)) throw new Exception("Install failed: Pro VR.exe was not extracted.");

        // 5. shortcuts (Desktop + Start Menu)
        string desk = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        CreateShortcut(Path.Combine(desk, "Pro VR.lnk"), appExe, installDir, appExe, "Pro VR — floating real YouTube & Brave screens");
        CreateShortcut(Path.Combine(programs, "Pro VR.lnk"), appExe, installDir, appExe, "Pro VR — floating real YouTube & Brave screens");
        if (File.Exists(uninstExe))
            CreateShortcut(Path.Combine(programs, "Uninstall Pro VR.lnk"), uninstExe, installDir, uninstExe, "Remove Pro VR from this PC");

        // 6. Apps & Features entry (per-user, no admin needed)
        try
        {
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                if (k != null)
                {
                    k.SetValue("DisplayName", AppName + " " + Version);
                    k.SetValue("DisplayVersion", Version);
                    k.SetValue("Publisher", Publisher);
                    k.SetValue("InstallLocation", installDir);
                    k.SetValue("DisplayIcon", appExe + ",0");
                    k.SetValue("UninstallString", "\"" + uninstExe + "\"");
                    k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    k.SetValue("EstimatedSize", EstimateKb(installDir), RegistryValueKind.DWord);
                }
            }
        }
        catch { }

        Report(progress, 100, "Installed!");

        // 7. launch the app
        if (!noLaunch)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(appExe);
                psi.WorkingDirectory = installDir;
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            catch { }
        }
    }

    static int EstimateKb(string dir)
    {
        try
        {
            long sum = 0;
            foreach (FileInfo f in new DirectoryInfo(dir).GetFiles("*", SearchOption.AllDirectories)) sum += f.Length;
            long kb = sum / 1024;
            return kb > int.MaxValue ? int.MaxValue : (int)kb;
        }
        catch { return 0; }
    }

    static void Report(Action<int, string> progress, int pct, string msg)
    {
        if (progress != null) progress(pct, msg);
    }

    static void CreateShortcut(string lnk, string target, string workDir, string icon, string desc)
    {
        try
        {
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            if (t == null) return;
            dynamic shell = Activator.CreateInstance(t);
            dynamic sc = shell.CreateShortcut(lnk);
            sc.TargetPath = target;
            sc.WorkingDirectory = workDir;
            sc.IconLocation = icon + ",0";
            sc.Description = desc;
            sc.Save();
        }
        catch { }
    }
}

class InstallForm : Form
{
    readonly string _dir;
    readonly bool _noLaunch;
    readonly Label _lbl;
    readonly ProgressBar _bar;
    readonly Button _btn;
    public int ExitCode = 0;

    public InstallForm(string dir, bool noLaunch)
    {
        _dir = dir;
        _noLaunch = noLaunch;
        Text = "Pro VR Setup";
        ClientSize = new Size(470, 132);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(10, 15, 27);
        ForeColor = Color.White;
        Font = new Font("Segoe UI", 10f);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

        _lbl = new Label();
        _lbl.Text = "Installing Pro VR " + Installer.Version + "…";
        _lbl.AutoSize = false;
        _lbl.Left = 22; _lbl.Top = 20; _lbl.Width = 426; _lbl.Height = 24;
        Controls.Add(_lbl);

        _bar = new ProgressBar();
        _bar.Left = 22; _bar.Top = 54; _bar.Width = 426; _bar.Height = 18;
        _bar.Minimum = 0; _bar.Maximum = 100;
        Controls.Add(_bar);

        _btn = new Button();
        _btn.Text = "Close";
        _btn.Left = 358; _btn.Top = 88; _btn.Width = 90; _btn.Height = 30;
        _btn.FlatStyle = FlatStyle.Flat;
        _btn.FlatAppearance.BorderColor = Color.FromArgb(90, 110, 150);
        _btn.BackColor = Color.FromArgb(24, 34, 54);
        _btn.ForeColor = Color.White;
        _btn.Visible = false;
        _btn.Click += delegate { Close(); };
        Controls.Add(_btn);

        Shown += delegate { ThreadPool.QueueUserWorkItem(Work); };
    }

    void Work(object state)
    {
        try
        {
            Installer.InstallCore(_dir, Report, _noLaunch);
            Report(100, "Installed! Opening Pro VR…");
            Thread.Sleep(700);
            try { BeginInvoke((Action)delegate { ExitCode = 0; Close(); }); } catch { }
        }
        catch (Exception ex)
        {
            string msg = ex.Message;
            try
            {
                BeginInvoke((Action)delegate
                {
                    _lbl.ForeColor = Color.FromArgb(255, 150, 130);
                    _lbl.Text = "Install failed";
                    _bar.Value = 0;
                    MessageBox.Show(this, "Pro VR could not be installed:\n\n" + msg, "Pro VR Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    _btn.Visible = true;
                });
            }
            catch { }
        }
    }

    void Report(int pct, string msg)
    {
        try
        {
            BeginInvoke((Action)delegate
            {
                if (pct >= 0 && pct <= 100) _bar.Value = pct;
                _lbl.Text = msg;
            });
        }
        catch { }
    }
}
