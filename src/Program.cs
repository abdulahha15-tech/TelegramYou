using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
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

        private class Engine
        {
            public string Name;
            public string Path;
            public bool IsFirefox;
            public bool IsOpera;
        }

        private static string LocalAppData { get { return Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData); } }
        private static string Pf { get { return Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles); } }
        private static string Pf86 { get { return Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86); } }

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                string exePath = Assembly.GetExecutingAssembly().Location;
                string baseDir = Path.GetDirectoryName(exePath);
                string index = Path.Combine(baseDir, "www", "index.html");
                string appDir = baseDir;

                // Если папки www рядом с exe нет (например, exe скопирован на рабочий стол
                // или запущен через ярлык) — распаковываем встроенную копию интерфейса.
                if (!File.Exists(index))
                {
                    string dataRoot = Path.Combine(LocalAppData, "TelegramYou");
                    string extractedDir = Path.Combine(dataRoot, "app");
                    string stampFile = Path.Combine(extractedDir, ".build");
                    string stamp = new FileInfo(exePath).Length + "_" + new FileInfo(exePath).LastWriteTimeUtc.Ticks;
                    string extractedIndex = Path.Combine(extractedDir, "www", "index.html");
                    bool needExtract = !File.Exists(extractedIndex);
                    if (!needExtract)
                    {
                        try { needExtract = !File.Exists(stampFile) || File.ReadAllText(stampFile).Trim() != stamp; }
                        catch { needExtract = true; }
                    }
                    if (needExtract)
                    {
                        string zipPath = Path.Combine(dataRoot, "www_bundle.zip");
                        if (Directory.Exists(extractedDir)) Directory.Delete(extractedDir, true);
                        Directory.CreateDirectory(extractedDir);
                        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("TelegramYou.www.zip"))
                        {
                            if (s == null) throw new FileNotFoundException("Встроенный интерфейс не найден");
                            using (var fs = File.Create(zipPath)) s.CopyTo(fs);
                        }
                        ZipFile.ExtractToDirectory(zipPath, Path.Combine(extractedDir, "www"));
                        File.Delete(zipPath);
                        File.WriteAllText(stampFile, stamp);
                    }
                    if (File.Exists(extractedIndex))
                    {
                        index = extractedIndex;
                        appDir = extractedDir;
                    }
                }

                if (!File.Exists(index))
                {
                    MessageBox.Show("Не найдены файлы Telegram You (www\\index.html).\nСкопируйте TelegramYou.exe заново или распакуйте архив целиком.", "Telegram You", MessageBoxButtons.OK, MessageBoxIcon.Error);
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

                    string data = Path.Combine(LocalAppData, "TelegramYou");
                    Directory.CreateDirectory(data);
                    string ud = Path.Combine(data, "WebView2");

                    // Выбор браузера: --browser=chrome|edge|opera|operagx|firefox|brave|yandex|vivaldi,
                    // либо файл %LOCALAPPDATA%\TelegramYou\browser.txt, иначе — первый найденный.
                    string pref = null;
                    bool debug = false;
                    for (int i = 0; i < args.Length; i++)
                    {
                        string a = args[i];
                        if (a == "--debug") debug = true;
                        else if (a.StartsWith("--browser=")) pref = a.Substring("--browser=".Length);
                        else if (a.StartsWith("--")) pref = a.Substring(2);
                    }
                    if (string.IsNullOrEmpty(pref))
                    {
                        string cfg = Path.Combine(data, "browser.txt");
                        try { if (File.Exists(cfg)) pref = File.ReadAllText(cfg).Trim(); } catch { }
                    }

                    Engine engine = FindEngine(pref);
                    string url = new Uri(index).AbsoluteUri;

                    if (engine == null)
                    {
                        // Ни один из поддерживаемых браузеров не найден — откроем браузером по умолчанию
                        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                        return 0;
                    }

                    string exeArgs;
                    if (engine.IsFirefox)
                    {
                        string ffProfile = Path.Combine(data, "FirefoxProfile");
                        Directory.CreateDirectory(ffProfile);
                        exeArgs = "-no-remote -profile \"" + ffProfile + "\" -new-window \"" + url + "\"";
                    }
                    else
                    {
                        var sb = new StringBuilder();
                        if (!engine.IsOpera) sb.Append("--app=\"").Append(url).Append("\" ");
                        sb.Append("--user-data-dir=\"").Append(ud).Append("\" ");
                        sb.Append("--window-size=1320,880 ");
                        sb.Append("--no-first-run --disable-sync --disable-background-networking ");
                        sb.Append("--no-default-browser-check --disable-component-update --disable-domain-reliability ");
                        if (engine.Name == "edge")
                            sb.Append("--disable-features=msEdgeFirstRunExperience,msImplicitSignin,msEdgeOnRamp,EdgeCollections,msEdgeShoppingAssist,EdgeWallet,EdgeSidebar,msEdgeCopilot ");
                        sb.Append("--disable-extensions --disable-notifications ");
                        if (debug) sb.Append("--remote-debugging-port=9333 ");
                        // Opera и Opera GX игнорируют --app (открывают стартовую страницу), поэтому
                        // там открываем обычное окно с адресом приложения.
                        if (engine.IsOpera) sb.Append("\"").Append(url).Append("\"");
                        else sb.Append("about:blank");
                        exeArgs = sb.ToString();
                    }

                    var psi = new ProcessStartInfo(engine.Path, exeArgs)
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

        private static void AddDirect(List<Engine> list, string name, string exeName, params string[] candidateDirs)
        {
            foreach (var dir in candidateDirs)
            {
                if (string.IsNullOrEmpty(dir)) continue;
                string p = Path.Combine(dir, exeName);
                if (File.Exists(p) && !list.Exists(delegate(Engine e) { return string.Equals(e.Path, p, StringComparison.OrdinalIgnoreCase); }))
                    list.Add(new Engine { Name = name, Path = p, IsFirefox = name == "firefox", IsOpera = name == "opera" || name == "operagx" });
            }
        }

        private static void AddVersioned(List<Engine> list, string name, string exeName, params string[] appDirs)
        {
            foreach (var app in appDirs)
            {
                if (string.IsNullOrEmpty(app) || !Directory.Exists(app)) continue;
                try
                {
                    foreach (var dir in Directory.GetDirectories(app))
                    {
                        string exe = Path.Combine(dir, exeName);
                        if (File.Exists(exe) && !list.Exists(delegate(Engine e) { return string.Equals(e.Path, exe, StringComparison.OrdinalIgnoreCase); }))
                            list.Add(new Engine { Name = name, Path = exe, IsFirefox = name == "firefox", IsOpera = name == "opera" || name == "operagx" });
                    }
                }
                catch { }
                AddDirect(list, name, exeName, app);
            }
        }

        private static Engine FindEngine(string pref)
        {
            var list = new List<Engine>();
            // Microsoft Edge (и Edge WebView2 как запасной вариант)
            AddVersioned(list, "edge", "msedge.exe",
                Path.Combine(Pf86, "Microsoft", "Edge", "Application"),
                Path.Combine(Pf, "Microsoft", "Edge", "Application"),
                Path.Combine(LocalAppData, "Microsoft", "Edge", "Application"));
            // Google Chrome
            AddDirect(list, "chrome", "chrome.exe",
                Path.Combine(Pf, "Google", "Chrome", "Application"),
                Path.Combine(Pf86, "Google", "Chrome", "Application"),
                Path.Combine(LocalAppData, "Google", "Chrome", "Application"));
            // Opera
            AddDirect(list, "opera", "launcher.exe",
                Path.Combine(LocalAppData, "Programs", "Opera"),
                Path.Combine(Pf, "Opera"),
                Path.Combine(Pf86, "Opera"));
            AddDirect(list, "opera", "opera.exe", Path.Combine(LocalAppData, "Programs", "Opera"));
            // Opera GX
            AddDirect(list, "operagx", "opera.exe",
                Path.Combine(LocalAppData, "Programs", "Opera GX"),
                Path.Combine(Pf, "Opera GX"),
                Path.Combine(Pf86, "Opera GX"));
            AddDirect(list, "operagx", "launcher.exe",
                Path.Combine(LocalAppData, "Programs", "Opera GX"),
                Path.Combine(Pf, "Opera GX"));
            // Brave
            AddDirect(list, "brave", "brave.exe",
                Path.Combine(Pf, "BraveSoftware", "Brave-Browser", "Application"),
                Path.Combine(Pf86, "BraveSoftware", "Brave-Browser", "Application"),
                Path.Combine(LocalAppData, "BraveSoftware", "Brave-Browser", "Application"));
            // Яндекс.Браузер
            AddDirect(list, "yandex", "browser.exe",
                Path.Combine(LocalAppData, "Yandex", "YandexBrowser", "Application"),
                Path.Combine(Pf, "Yandex", "YandexBrowser", "Application"),
                Path.Combine(Pf86, "Yandex", "YandexBrowser", "Application"));
            // Vivaldi
            AddDirect(list, "vivaldi", "vivaldi.exe",
                Path.Combine(LocalAppData, "Vivaldi", "Application"),
                Path.Combine(Pf, "Vivaldi", "Application"),
                Path.Combine(Pf86, "Vivaldi", "Application"));
            // Mozilla Firefox
            AddDirect(list, "firefox", "firefox.exe",
                Path.Combine(Pf, "Mozilla Firefox"),
                Path.Combine(Pf86, "Mozilla Firefox"),
                Path.Combine(LocalAppData, "Mozilla Firefox"));
            // Edge WebView2 (только если Edge не найден)
            AddVersioned(list, "edge", "msedgewebview2.exe",
                Path.Combine(Pf86, "Microsoft", "EdgeWebView", "Application"),
                Path.Combine(Pf, "Microsoft", "EdgeWebView", "Application"));

            if (!string.IsNullOrEmpty(pref))
            {
                string want = pref.Trim().ToLowerInvariant().Replace(" ", "").Replace("-", "");
                if (want == "gx") want = "operagx";
                if (want == "googlechrome") want = "chrome";
                if (want == "mozilla" || want == "mozillafirefox") want = "firefox";
                if (want == "yandexbrowser" || want == "yandex") want = "yandex";
                if (want == "msedge" || want == "microsoftedge") want = "edge";
                foreach (var e in list) if (e.Name == want) return e;
                // Если запрошенный браузер не найден — продолжаем автопоиск ниже
            }
            string[] order = { "edge", "chrome", "opera", "operagx", "brave", "yandex", "vivaldi", "firefox" };
            foreach (var n in order)
                foreach (var e in list)
                    if (e.Name == n) return e;
            return null;
        }
    }
}
