/* Pro VR uninstaller (written by the installer as "Uninstall Pro VR.exe") */
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using Microsoft.Win32;

static class Uninstaller
{
    [STAThread]
    static void Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        bool silent = false;
        foreach (string a in args)
        {
            string al = a.ToLowerInvariant();
            if (al == "/s" || al == "/silent" || al == "/quiet") silent = true;
        }
        if (!silent)
        {
            Application.EnableVisualStyles();
            DialogResult r = MessageBox.Show(
                "Remove Pro VR from this PC?\n\n• The app, its shortcuts and the Apps list entry will be deleted\n• Saved logins / preferences in %APPDATA%\\Pro VR will also be removed\n\nYour personal files are not touched.",
                "Uninstall Pro VR", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
            if (r != DialogResult.Yes) return;
        }

        // close the app if it is running from this install folder
        try
        {
            foreach (Process p in Process.GetProcessesByName("Pro VR"))
            {
                try
                {
                    if (p.MainModule.FileName.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) { p.Kill(); p.WaitForExit(5000); }
                }
                catch { }
            }
        }
        catch { }

        string desktop = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Pro VR.lnk");
        string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        TryDelete(desktop);
        TryDelete(Path.Combine(programs, "Pro VR.lnk"));
        TryDelete(Path.Combine(programs, "Uninstall Pro VR.lnk"));
        try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\ProVR", false); } catch { }

        string appData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Pro VR");
        // this exe lives inside the install folder, so let cmd.exe delete the folder after we exit.
        // cmd must NOT run with its working directory inside the install folder (else the folder itself stays locked).
        // retry removing the install folder for a few seconds: Windows can keep it locked briefly while the app / this exe exits
        string cmd = "/c timeout /t 2 /nobreak >nul & for /l %i in (1,1,15) do @(if exist \"" + dir + "\" (rmdir /s /q \"" + dir + "\" 2>nul & timeout /t 1 /nobreak >nul)) & rmdir /s /q \"" + appData + "\"";
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", cmd);
            psi.WorkingDirectory = Path.GetTempPath();
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            Process.Start(psi);
        }
        catch { }
    }

    static void TryDelete(string p)
    {
        try { if (File.Exists(p)) File.Delete(p); } catch { }
    }
}
