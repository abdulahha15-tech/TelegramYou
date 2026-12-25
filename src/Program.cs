using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace TelegramYouLauncher
{
    internal static class Program
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string cls, string title);
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr h);

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                string appDir = AppDomain.CurrentDomain.BaseDirectory;
                string index = Path.Combine(appDir, "www", "index.html");
                if (!File.Exists(index))
                {
                    MessageBox.Show("Не найдены файлы Telegram You (www\\index.html) рядом с TelegramYou.exe.\nРаспакуйте архив целиком.", "Telegram You", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return 1;
                }

                // Уже запущено — покажем существующее окно
                bool createdNew;
                using (var mutex = new Mutex(true, "TelegramYou_SingleInstance", out createdNew))
                {
                    if (!createdNew)
                    {
                        IntPtr existing = FindWindow(null, "Telegram You");
                        if (existing != IntPtr.Zero) { SetForegroundWindow(existing); return 0; }
                    }

                    string engine = FindEngine();
                    string url = new Uri(index).AbsoluteUri;
                    string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "TelegramYou");
                    Directory.CreateDirectory(data);
                    string ud = Path.Combine(data, "WebView2");

                    if (engine == null)
                    {
                        // запасной вариант — системный браузер
                        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                        return 0;
                    }

                    var sb = new StringBuilder();
                    sb.Append("--app=\"").Append(url).Append("\" ");
                    sb.Append("--user-data-dir=\"").Append(ud).Append("\" ");
                    sb.Append("--window-size=1320,880 ");
                    sb.Append("--no-first-run --disable-sync --disable-background-networking ");
                    sb.Append("--no-default-browser-check --disable-component-update --disable-domain-reliability ");
                    sb.Append("--disable-features=msEdgeFirstRunExperience,msImplicitSignin,msEdgeOnRamp,EdgeCollections,msEdgeShoppingAssist,EdgeWallet,EdgeSidebar,msEdgeCopilot ");
                    sb.Append("--disable-extensions --disable-notifications ");
                    for (int i = 0; i < args.Length; i++)
                    {
                        if (args[i] == "--debug") sb.Append("--remote-debugging-port=9333 ");
                    }
                    sb.Append("about:blank");

                    var psi = new ProcessStartInfo(engine, sb.ToString())
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WorkingDirectory = appDir
                    };
                    var child = Process.Start(psi);
                    if (child == null)
                    {
                        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                        return 0;
                    }
                    // Ждём, пока пользователь закроет окно приложения
                    child.WaitForExit();
                    try
                    {
                        if (!child.HasExited) child.Kill();
                    }
                    catch { }
                    return 0;
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Telegram You не смог запуститься: " + ex.Message, "Telegram You", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        private static string FindEngine()
        {
            string[] roots = {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)
            };
            foreach (var root in roots)
            {
                string app = Path.Combine(root, "Microsoft", "Edge", "Application");
                if (Directory.Exists(app))
                {
                    foreach (var dir in Directory.GetDirectories(app))
                    {
                        string exe = Path.Combine(dir, "msedge.exe");
                        if (File.Exists(exe)) return exe;
                    }
                }
            }
            foreach (var root in roots)
            {
                string app = Path.Combine(root, "Microsoft", "EdgeWebView", "Application");
                if (Directory.Exists(app))
                {
                    foreach (var dir in Directory.GetDirectories(app))
                    {
                        string exe = Path.Combine(dir, "msedgewebview2.exe");
                        if (File.Exists(exe)) return exe;
                    }
                }
            }
            return null;
        }
    }
}
