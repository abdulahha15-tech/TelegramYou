using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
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

        private const string AppVersion = "2.8";
        private const string UpdateRepo = "abdulahha15-tech/TelegramYou";
        private static string UpdateDir { get { return Path.Combine(LocalAppData, "TelegramYou", "update"); } }

        private static void InitTls()
        {
            try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; } catch { }
        }

        private static string NormalizeVersion(string v)
        {
            if (v == null) return "";
            v = v.Trim();
            if (v.StartsWith("v", StringComparison.OrdinalIgnoreCase)) v = v.Substring(1);
            return v;
        }

        private static int CompareVersions(string a, string b)
        {
            string[] pa = NormalizeVersion(a).Split('.');
            string[] pb = NormalizeVersion(b).Split('.');
            int n = Math.Max(pa.Length, pb.Length);
            for (int i = 0; i < n; i++)
            {
                int x = 0, y = 0;
                if (i < pa.Length) int.TryParse(pa[i], out x);
                if (i < pb.Length) int.TryParse(pb[i], out y);
                if (x != y) return x < y ? -1 : 1;
            }
            return 0;
        }

        // Если прошлый запуск скачал обновление — заменяем exe и запускаем новую версию.
        private static bool TryApplyUpdate(string exePath, string[] args)
        {
            try
            {
                string updExe = Path.Combine(UpdateDir, "TelegramYou.exe");
                string verFile = Path.Combine(UpdateDir, "version.txt");
                if (!File.Exists(updExe) || !File.Exists(verFile)) return false;
                string ver = File.ReadAllText(verFile, Encoding.UTF8);
                if (CompareVersions(ver, AppVersion) <= 0) return false;

                string old = exePath + ".old";
                try { if (File.Exists(old)) File.Delete(old); } catch { }
                bool replaced = false;
                try
                {
                    File.Move(exePath, old);
                    try
                    {
                        File.Copy(updExe, exePath, true);
                        replaced = true;
                    }
                    catch
                    {
                        try { File.Move(old, exePath); } catch { }
                        throw;
                    }
                }
                catch { replaced = false; }

                string target = exePath;
                if (replaced)
                {
                    try { File.Delete(updExe); } catch { }
                    try { File.Delete(verFile); } catch { }
                }
                else
                {
                    target = updExe;
                }

                var sb = new StringBuilder();
                for (int i = 0; i < args.Length; i++) { if (i > 0) sb.Append(' '); sb.Append('"').Append(args[i]).Append('"'); }
                var psiNew = new ProcessStartInfo(target, sb.ToString())
                {
                    UseShellExecute = false,
                    WorkingDirectory = Path.GetDirectoryName(exePath)
                };
                Process.Start(psiNew);
                return true;
            }
            catch { return false; }
        }

        // В фоне проверяем свежий релиз на GitHub и автоматически скачиваем новую версию.
        private static void StartUpdateCheck()
        {
            var t = new Thread(UpdateCheckWorker);
            t.IsBackground = true;
            t.Start();
        }

        private static void UpdLog(string s)
        {
            try
            {
                Directory.CreateDirectory(UpdateDir);
                File.AppendAllText(Path.Combine(UpdateDir, "update.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + s + Environment.NewLine, Encoding.UTF8);
            }
            catch { }
        }

        private static void UpdateCheckWorker()
        {
            try
            {
                InitTls();
                string ua = "TelegramYou/" + AppVersion;
                string api = "https://api.github.com/repos/" + UpdateRepo + "/releases/latest";
                var req = (HttpWebRequest)WebRequest.Create(api);
                req.UserAgent = ua;
                req.Accept = "application/vnd.github+json";
                req.Timeout = 15000;
                req.ReadWriteTimeout = 15000;
                string json;
                using (var resp = (HttpWebResponse)req.GetResponse())
                using (var sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                    json = sr.ReadToEnd();
                var m = Regex.Match(json, "\"tag_name\"\\s*:\\s*\"v?([0-9][0-9.]*)\"");
                if (!m.Success) { UpdLog("no tag in api response"); return; }
                string latest = m.Groups[1].Value;
                if (CompareVersions(latest, AppVersion) <= 0) { UpdLog("up to date (" + AppVersion + ", latest " + latest + ")"); return; }

                Directory.CreateDirectory(UpdateDir);
                string dl = "https://github.com/" + UpdateRepo + "/releases/latest/download/TelegramYou.exe";
                string tmp = Path.Combine(UpdateDir, "TelegramYou.exe.tmp");
                string dst = Path.Combine(UpdateDir, "TelegramYou.exe");
                using (var wc = new WebClient())
                {
                    wc.Headers.Add("User-Agent", ua);
                    wc.DownloadFile(dl, tmp);
                }
                var fi = new FileInfo(tmp);
                if (!fi.Exists || fi.Length < 100000) { try { fi.Delete(); } catch { } UpdLog("downloaded file too small"); return; }
                if (File.Exists(dst)) File.Delete(dst);
                File.Move(tmp, dst);
                File.WriteAllText(Path.Combine(UpdateDir, "version.txt"), latest, Encoding.UTF8);
                UpdLog("downloaded " + latest + " (" + fi.Length + " bytes)");
            }
            catch (Exception ex) { UpdLog("ERR " + ex.GetType().Name + ": " + ex.Message); }
        }

        /* ---------- Нативные уведомления Windows (через трей) ----------
           Страница шлёт GET http://127.0.0.1:47821/notify?title=...&text=... —
           лаунчер показывает системное уведомление Windows (BalloonTip в области уведомлений). */
        private static NotifyIcon _tray;
        private static Control _notifyUi;

        private static string NUrlDecode(string s)
        {
            try { return Uri.UnescapeDataString(s.Replace("+", " ")); } catch { return s; }
        }

        private static string NQueryParam(string path, string key)
        {
            int q = path.IndexOf('?');
            if (q < 0) return "";
            string qs = path.Substring(q + 1);
            foreach (string part in qs.Split('&'))
            {
                int eq = part.IndexOf('=');
                if (eq <= 0) continue;
                if (string.Equals(part.Substring(0, eq), key, StringComparison.OrdinalIgnoreCase))
                    return NUrlDecode(part.Substring(eq + 1));
            }
            return "";
        }

        private static void NotifyServerLoop()
        {
            TcpListener listener;
            try { listener = new TcpListener(IPAddress.Loopback, 47821); listener.Start(); }
            catch { return; }
            while (true)
            {
                try
                {
                    using (TcpClient client = listener.AcceptTcpClient())
                    {
                        client.ReceiveTimeout = 1500; client.SendTimeout = 1500;
                        using (NetworkStream stream = client.GetStream())
                        {
                            byte[] buf = new byte[8192]; int total = 0;
                            while (total < buf.Length)
                            {
                                int n = stream.Read(buf, total, buf.Length - total);
                                if (n <= 0) break;
                                total += n;
                                string cur = Encoding.ASCII.GetString(buf, 0, total);
                                if (cur.IndexOf("\r\n\r\n", StringComparison.Ordinal) >= 0) break;
                            }
                            string req = Encoding.ASCII.GetString(buf, 0, total);
                            int nl = req.IndexOf('\n');
                            string first = nl > 0 ? req.Substring(0, nl).Trim() : req.Trim();
                            string target = "/";
                            int sp1 = first.IndexOf(' ');
                            if (sp1 > 0)
                            {
                                int sp2 = first.IndexOf(' ', sp1 + 1);
                                target = sp2 > sp1 ? first.Substring(sp1 + 1, sp2 - sp1 - 1) : first.Substring(sp1 + 1).Trim();
                            }
                            if (target.StartsWith("/notify", StringComparison.OrdinalIgnoreCase))
                            {
                                ShowNativeNotify(NQueryParam(target, "title"), NQueryParam(target, "text"));
                            }
                            string body = target.StartsWith("/ping", StringComparison.OrdinalIgnoreCase) ? "PONG" : "OK";
                            byte[] resp = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n" + body);
                            try { stream.Write(resp, 0, resp.Length); } catch { }
                        }
                    }
                }
                catch { }
            }
        }

        private static void ShowNativeNotify(string title, string text)
        {
            try
            {
                if (_notifyUi == null || !_notifyUi.IsHandleCreated) return;
                if (string.IsNullOrEmpty(title)) title = "Telegram You";
                if (title.Length > 60) title = title.Substring(0, 60);
                if (text != null && text.Length > 240) text = text.Substring(0, 240);
                _notifyUi.BeginInvoke((Action)delegate
                {
                    try { if (_tray != null) _tray.ShowBalloonTip(8000, title, text ?? "", ToolTipIcon.Info); } catch { }
                });
            }
            catch { }
        }

        private static void StartNotifyServer(string exePath)
        {
            try
            {
                var th = new Thread(delegate()
                {
                    try
                    {
                        _notifyUi = new Control();
                        _notifyUi.CreateControl();
                        Icon ico = null;
                        try { ico = Icon.ExtractAssociatedIcon(exePath); } catch { }
                        _tray = new NotifyIcon();
                        _tray.Icon = ico ?? SystemIcons.Application;
                        _tray.Text = "Telegram You";
                        _tray.Visible = true;
                        _tray.BalloonTipClicked += delegate
                        {
                            try { IntPtr h = FindWindow(null, "Telegram You"); if (h != IntPtr.Zero) SetForegroundWindow(h); } catch { }
                        };
                        var lt = new Thread(NotifyServerLoop); lt.IsBackground = true; lt.Start();
                        Application.Run(new ApplicationContext());
                    }
                    catch { }
                });
                th.IsBackground = true;
                th.SetApartmentState(ApartmentState.STA);
                th.Start();
            }
            catch { }
        }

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
                // Если прошлый запуск уже скачал новую версию — запускаем её.
                if (TryApplyUpdate(exePath, args)) return 0;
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

                    StartNotifyServer(exePath);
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
                        sb.Append("--disable-extensions ");
                        // Микрофон и звук звонка: окно --app не показывает запрос доступа к микрофону (а для file:// он и вовсе блокируется),
                        // поэтому заранее разрешаем доступ к реальному микрофону и автовоспроизведение звука.
                        sb.Append("--use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required ");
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
                    // В фоне проверяем обновления и сразу скачиваем новую версию
                    StartUpdateCheck();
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
