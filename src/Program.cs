using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Authentication;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace TelegramYouLauncher
{
    internal static class Program
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string cls, string title);
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr h);
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

        private static Process FindAppBrowserProcess()
        {
            try
            {
                IntPtr h = FindAppWindow();
                if (h == IntPtr.Zero) return null;
                uint pid = 0;
                GetWindowThreadProcessId(h, out pid);
                if (pid != 0) return Process.GetProcessById((int)pid);
            }
            catch { }
            return null;
        }

        private static void WaitForProcessOrWindow(Process p)
        {
            try
            {
                // Ждём закрытия окна приложения (это надёжнее, чем ждать конкретный процесс:
                // Edge может передать окно уже запущенному процессу и родительский процесс завершится).
                int stableGone = 0;
                while (true)
                {
                    Thread.Sleep(1500);
                    if (FindAppWindow() == IntPtr.Zero)
                    {
                        stableGone++;
                        if (stableGone >= 2) break;
                    }
                    else stableGone = 0;
                    if (p != null && p.HasExited && FindAppWindow() == IntPtr.Zero) break;
                }
            }
            catch { }
        }

        private static IntPtr FindAppWindow()
        {
            IntPtr found = IntPtr.Zero;
            try
            {
                EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
                {
                    try
                    {
                        if (!IsWindowVisible(hWnd)) return true;
                        var sb = new StringBuilder(256);
                        GetWindowText(hWnd, sb, sb.Capacity);
                        string t = sb.ToString();
                        if (t.IndexOf("Telegram You", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            found = hWnd;
                            return false;
                        }
                    }
                    catch { }
                    return true;
                }, IntPtr.Zero);
            }
            catch { }
            return found;
        }

        private static bool FocusAppWindow()
        {
            try
            {
                IntPtr h = FindAppWindow();
                if (h != IntPtr.Zero) { SetForegroundWindow(h); return true; }
            }
            catch { }
            return false;
        }

        /* Состояние окна приложения для присутствия: open — окно открыто, min — свёрнуто, none — окно не найдено. */
        private static string WinStateText()
        {
            try
            {
                IntPtr h = FindAppWindow();
                if (h == IntPtr.Zero) return "none";
                if (IsIconic(h)) return "min";
                return "open";
            }
            catch { return "none"; }
        }

        private static void WaitForAppWindowClose()
        {
            try
            {
                while (FindAppWindow() != IntPtr.Zero) Thread.Sleep(1500);
            }
            catch { }
        }

        /* Уведомления Windows могли быть выключены в параметрах системы (ToastEnabled=0) —
           включаем их, чтобы системные уведомления о звонках и сообщениях реально показывались. */
        private static void EnsureWindowsNotifications()
        {
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\PushNotifications", true))
                {
                    if (k != null)
                    {
                        object v = k.GetValue("ToastEnabled");
                        if (v == null || Convert.ToInt32(v) != 1)
                        {
                            k.SetValue("ToastEnabled", 1, RegistryValueKind.DWord);
                            UpdLog("ToastEnabled set to 1");
                        }
                    }
                }
                using (var k2 = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings"))
                {
                    if (k2 != null)
                    {
                        object v2 = k2.GetValue("NOC_GLOBAL_SETTING_TOASTS_ENABLED");
                        if (v2 == null || Convert.ToInt32(v2) != 1)
                        {
                            k2.SetValue("NOC_GLOBAL_SETTING_TOASTS_ENABLED", 1, RegistryValueKind.DWord);
                            UpdLog("NOC_GLOBAL_SETTING_TOASTS_ENABLED set to 1");
                        }
                    }
                }
            }
            catch (Exception ex) { UpdLog("EnsureWindowsNotifications ERR " + ex.Message); }
        }

        private const string AppVersion = "2.12";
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

        /* ---------- Автообновление ----------
           Лаунчер (в т.ч. когда окно закрыто и он сидит в трее) периодически проверяет новые релизы,
           сам скачивает новую версию и автоматически перезапускает приложение на ней.
           Помощник: обновлённый exe запускается с "--apply-update <pid> <путь>" — ждёт выхода старого
           лаунчера, заменяет установленный exe и запускает его с флагом "--after-update"
           (новый лаунчер закрывает старое окно со старым интерфейсом и открывает свежее). */
        private static int _autoApplyBusy = 0;

        private static bool ApplyUpdateFromHelper(string pidStr, string targetPath)
        {
            try
            {
                int pid;
                if (int.TryParse(pidStr, out pid))
                {
                    try { var p = Process.GetProcessById(pid); p.WaitForExit(20000); } catch { }
                }
                string self = Assembly.GetExecutingAssembly().Location;
                if (string.IsNullOrEmpty(targetPath)) targetPath = Path.Combine(LocalAppData, "TelegramYou", "TelegramYou.exe");
                bool ok = false;
                for (int i = 0; i < 40 && !ok; i++)
                {
                    try
                    {
                        if (!string.Equals(Path.GetFullPath(self), Path.GetFullPath(targetPath), StringComparison.OrdinalIgnoreCase))
                            File.Copy(self, targetPath, true);
                        ok = true;
                    }
                    catch { Thread.Sleep(500); }
                }
                if (!ok) return false;
                try { File.Delete(Path.Combine(UpdateDir, "version.txt")); } catch { }
                var psi = new ProcessStartInfo(targetPath, "--after-update")
                {
                    UseShellExecute = false,
                    WorkingDirectory = Path.GetDirectoryName(targetPath)
                };
                Process.Start(psi);
                return true;
            }
            catch { return false; }
        }

        private static void CloseAppWindowForUpdate()
        {
            try
            {
                IntPtr h = FindAppWindow();
                if (h == IntPtr.Zero) return;
                PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); // WM_CLOSE старому окну
                for (int i = 0; i < 30 && FindAppWindow() != IntPtr.Zero; i++) Thread.Sleep(200);
                if (FindAppWindow() != IntPtr.Zero)
                {
                    Process p = FindAppBrowserProcess();
                    if (p != null) { try { p.Kill(); } catch { } }
                    for (int i = 0; i < 25 && FindAppWindow() != IntPtr.Zero; i++) Thread.Sleep(200);
                }
                Thread.Sleep(500);
            }
            catch { }
        }

        private static void AutoApplyUpdate(string latest)
        {
            if (Interlocked.Exchange(ref _autoApplyBusy, 1) != 0) return;
            try
            {
                string updExe = Path.Combine(UpdateDir, "TelegramYou.exe");
                string verFile = Path.Combine(UpdateDir, "version.txt");
                if (!File.Exists(updExe) || !File.Exists(verFile)) { Interlocked.Exchange(ref _autoApplyBusy, 0); return; }
                string exePath = Assembly.GetExecutingAssembly().Location;
                string target = exePath;
                if (exePath.IndexOf(Path.Combine("TelegramYou", "update"), StringComparison.OrdinalIgnoreCase) >= 0)
                    target = Path.Combine(LocalAppData, "TelegramYou", "TelegramYou.exe");
                UpdLog("auto-apply " + latest + " -> " + target);
                var psi = new ProcessStartInfo(updExe, "--apply-update " + Process.GetCurrentProcess().Id + " \"" + target + "\"")
                {
                    UseShellExecute = false,
                    WorkingDirectory = UpdateDir
                };
                Process.Start(psi);
                Thread.Sleep(300);
                Environment.Exit(0);
            }
            catch (Exception ex) { UpdLog("auto-apply ERR " + ex.Message); Interlocked.Exchange(ref _autoApplyBusy, 0); }
        }

        // В фоне проверяем свежий релиз на GitHub, автоматически скачиваем и ставим новую версию.
        private static void StartUpdateCheck()
        {
            var t = new Thread(delegate()
            {
                while (true)
                {
                    try { UpdateCheckWorker(); } catch { }
                    Thread.Sleep(30 * 60 * 1000); // повторная проверка каждые 30 минут (в т.ч. когда окно закрыто и лаунчер в трее)
                }
            });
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
                // Сразу ставим скачанное обновление без ручных действий пользователя.
                AutoApplyUpdate(latest);
            }
            catch (Exception ex) { UpdLog("ERR " + ex.GetType().Name + ": " + ex.Message); }
        }

        /* ---------- Нативные уведомления Windows (через трей) ----------
           Страница шлёт GET http://127.0.0.1:47821/notify?title=...&text=... —
           лаунчер показывает системное уведомление Windows (BalloonTip в области уведомлений). */
        private static NotifyIcon _tray;
        private static Control _notifyUi;
        private static string _notifyExePath = "";
        private static string _launchExe = "";
        private static string _launchArgs = "";
        private static string _launchDir = "";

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
                            else if (target.StartsWith("/state", StringComparison.OrdinalIgnoreCase))
                            {
                                BgSetState(NQueryParam(target, "digits"), NQueryParam(target, "name"), NQueryParam(target, "enabled"), NQueryParam(target, "pres"));
                            }
                            else if (target.StartsWith("/open", StringComparison.OrdinalIgnoreCase))
                            {
                                OpenAppFromTray();
                            }
                            string body = "OK";
                            if (target.StartsWith("/ping", StringComparison.OrdinalIgnoreCase)) body = "PONG";
                            else if (target.StartsWith("/winstate", StringComparison.OrdinalIgnoreCase)) body = WinStateText();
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
                if (string.IsNullOrEmpty(title)) title = "Telegram You";
                if (title.Length > 60) title = title.Substring(0, 60);
                if (text != null && text.Length > 240) text = text.Substring(0, 240);
                UpdLog("notify show title=" + title + " handle=" + (_notifyUi != null && _notifyUi.IsHandleCreated));
                if (_notifyUi == null || !_notifyUi.IsHandleCreated) return;
                _notifyUi.BeginInvoke((Action)delegate
                {
                    try
                    {
                        if (_tray != null) _tray.ShowBalloonTip(8000, title, text ?? "", ToolTipIcon.Info);
                        UpdLog("balloon shown: " + title);
                    }
                    catch (Exception ex) { UpdLog("balloon ERR " + ex.Message); }
                });
            }
            catch (Exception ex) { UpdLog("ShowNativeNotify ERR " + ex.Message); }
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
                        _notifyExePath = exePath;
                        IntPtr h = _notifyUi.Handle; // создаём handle явно, чтобы BeginInvoke работал
                        Icon ico = null;
                        try { ico = Icon.ExtractAssociatedIcon(exePath); } catch { }
                        _tray = new NotifyIcon();
                        _tray.Icon = ico ?? SystemIcons.Application;
                        _tray.Text = "Telegram You";
                        _tray.Visible = true;
                        _tray.BalloonTipClicked += delegate { OpenAppFromTray(); };
                        _tray.DoubleClick += delegate { OpenAppFromTray(); };
                        var menu = new ContextMenuStrip();
                        menu.Items.Add("Открыть Telegram You", null, delegate { OpenAppFromTray(); });
                        menu.Items.Add("Выход", null, delegate { try { _tray.Visible = false; _tray.Dispose(); } catch { } Environment.Exit(0); });
                        _tray.ContextMenuStrip = menu;
                        UpdLog("notify server ready handle=" + h);
                        var lt = new Thread(NotifyServerLoop); lt.IsBackground = true; lt.Start();
                        StartBgListener();
                        Application.Run(new ApplicationContext());
                    }
                    catch (Exception ex) { UpdLog("StartNotifyServer ERR " + ex.Message); }
                });
                th.IsBackground = true;
                th.SetApartmentState(ApartmentState.STA);
                th.Start();
            }
            catch { }
        }

        /* ---------- Фоновый слушатель звонков (когда окно Telegram You закрыто) ----------
           Лаунчер остаётся в трее, сам подключается к MQTT-брокеру и слушает топик
           tyou/2/in/<номер>/#. При входящем звонке (action=call) или пропущенном звонке
           (action=missed) показывает уведомление Windows, даже если окно приложения закрыто. */
        private static volatile string _bgDigits = "";
        private static volatile string _bgName = "";
        private static volatile bool _bgEnabled = false;
        private static volatile bool _bgPresVisible = true;
        private static int _bgLastPresOnline = -1;
        private static string _bgStateFile = "";
        private static bool _bgLoaded = false;
        private static Thread _bgThread = null;
        private static readonly object _bgSeenLock = new object();
        private static readonly HashSet<string> _bgSeen = new HashSet<string>();

        private static string CleanDigits(string s)
        {
            if (s == null) return "";
            var sb = new StringBuilder();
            foreach (char c in s) { if (c >= '0' && c <= '9') sb.Append(c); }
            return sb.ToString();
        }

        private static void LoadBgState()
        {
            try
            {
                if (_bgLoaded) return;
                _bgLoaded = true;
                _bgStateFile = Path.Combine(LocalAppData, "TelegramYou", "bg_state.txt");
                if (!File.Exists(_bgStateFile)) return;
                string[] lines = File.ReadAllLines(_bgStateFile, Encoding.UTF8);
                if (lines.Length >= 3)
                {
                    string d = CleanDigits(lines[0]);
                    bool en = lines[1].Trim() == "1" && d.Length >= 10;
                    string nm = "";
                    try { nm = Encoding.UTF8.GetString(Convert.FromBase64String(lines[2].Trim())); } catch { }
                    _bgDigits = en ? d : "";
                    _bgEnabled = en;
                    _bgName = nm;
                    _bgPresVisible = lines.Length < 4 || lines[3].Trim() != "0";
                }
            }
            catch { }
        }

        private static void SaveBgState()
        {
            try
            {
                if (string.IsNullOrEmpty(_bgStateFile)) _bgStateFile = Path.Combine(LocalAppData, "TelegramYou", "bg_state.txt");
                string txt = _bgDigits + "\n" + (_bgEnabled ? "1" : "0") + "\n" + Convert.ToBase64String(Encoding.UTF8.GetBytes(_bgName ?? "")) + "\n" + (_bgPresVisible ? "1" : "0");
                File.WriteAllText(_bgStateFile, txt, Encoding.UTF8);
            }
            catch { }
        }

        private static void BgSetState(string digitsRaw, string name, string enabled, string presRaw)
        {
            try
            {
                string d = CleanDigits(digitsRaw);
                if (d.Length < 10 || d.Length > 15) d = "";
                bool en = enabled == "1" && d.Length >= 10;
                bool pv = presRaw != "0";
                name = (name ?? "").Trim();
                if (name.Length > 80) name = name.Substring(0, 80);
                if (d != _bgDigits || name != _bgName || en != _bgEnabled || pv != _bgPresVisible)
                {
                    _bgDigits = d; _bgName = name; _bgEnabled = en; _bgPresVisible = pv;
                    SaveBgState();
                    UpdLog("bg state digits=" + (en ? d : "-") + " name=" + name + " pres=" + (pv ? "1" : "0"));
                }
            }
            catch (Exception ex) { UpdLog("bg state ERR " + ex.Message); }
        }

        private static void StartBgListener()
        {
            try
            {
                if (_bgThread != null) return;
                _bgThread = new Thread(BgListenerLoop);
                _bgThread.IsBackground = true;
                _bgThread.Start();
            }
            catch { }
        }

        private static void BgListenerLoop()
        {
            LoadBgState();
            while (true)
            {
                try
                {
                    string digits = _bgDigits;
                    if (!_bgEnabled || digits.Length < 10)
                    {
                        Thread.Sleep(2500);
                        continue;
                    }
                    BgMqttSession(digits);
                }
                catch (Exception ex) { try { UpdLog("bg loop ERR " + ex.Message); } catch { } }
                Thread.Sleep(3000);
            }
        }

        private static long BgNowMs()
        {
            return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        private static void BgMqttSession(string digits)
        {
            string[] hosts = { "broker.hivemq.com", "broker.emqx.io" };
            int attempt = 0;
            while (true)
            {
                if (!_bgEnabled || _bgDigits != digits) return;
                string host = hosts[attempt % hosts.Length];
                bool useTls = (attempt % 4 != 3);
                int port = useTls ? 8883 : 1883;
                attempt++;
                TcpClient tcp = null;
                Stream stream = null;
                try
                {
                    tcp = new TcpClient();
                    IAsyncResult ar = tcp.BeginConnect(host, port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(7000)) { try { tcp.Close(); } catch { } continue; }
                    tcp.EndConnect(ar);
                    if (useTls)
                    {
                        SslStream ssl = new SslStream(tcp.GetStream(), false);
                        ssl.ReadTimeout = 5000; // короткий таймаут чтения, чтобы раз в ~6 с публиковать присутствие и пинговать брокер
                        ssl.WriteTimeout = 8000;
                        // Явно включаем TLS 1.2: без .config .NET Framework по умолчанию предлагает только TLS 1.0, и брокеры рвут рукопожатие.
                        ssl.AuthenticateAsClient(host, null, (SslProtocols)((int)SslProtocols.Tls12 | (int)SslProtocols.Tls11 | (int)SslProtocols.Tls), false);
                        stream = ssl;
                    }
                    else
                    {
                        NetworkStream ns = tcp.GetStream();
                        ns.ReadTimeout = 5000;
                        ns.WriteTimeout = 8000;
                        stream = ns;
                    }
                    string cid = "ty_bg_" + Guid.NewGuid().ToString("N").Substring(0, 14);
                    BgSendConnect(stream, cid);
                    byte[] connack = BgReadPacket(stream);
                    if (connack == null || connack.Length < 3 || (connack[0] & 0xF0) != 0x20 || connack[2] != 0) throw new IOException("no CONNACK");
                    BgSendSubscribe(stream, "tyou/2/in/" + digits + "/#");
                    UpdLog("bg mqtt connected " + host + ":" + port + " for " + digits);
                    int lastPing = Environment.TickCount;
                    int lastPres = Environment.TickCount - 10000;
                    while (true)
                    {
                        if (!_bgEnabled || _bgDigits != digits) return;
                        byte[] pkt = BgReadPacket(stream);
                        if (pkt == null) break;
                        if (pkt.Length > 0 && (pkt[0] & 0xF0) == 0x30) BgHandlePublish(pkt);
                        int now = Environment.TickCount;
                        if (unchecked(now - lastPing) > 20000) { BgSendPing(stream); lastPing = now; }
                        if (unchecked(now - lastPres) > 6000) { BgPublishPresence(stream, digits); lastPres = now; }
                    }
                }
                catch (Exception ex) { try { UpdLog("bg mqtt " + host + " ERR " + ex.Message); } catch { } }
                finally
                {
                    try { if (stream != null) stream.Close(); } catch { }
                    try { if (tcp != null) tcp.Close(); } catch { }
                }
                Thread.Sleep(4000);
            }
        }

        private static void BgWriteVarLen(MemoryStream ms, int len)
        {
            do
            {
                int b = len % 128; len /= 128;
                if (len > 0) b |= 128;
                ms.WriteByte((byte)b);
            } while (len > 0);
        }

        private static void BgWriteUtf(MemoryStream ms, string s)
        {
            byte[] b = Encoding.UTF8.GetBytes(s);
            ms.WriteByte((byte)(b.Length >> 8)); ms.WriteByte((byte)(b.Length & 255));
            ms.Write(b, 0, b.Length);
        }

        private static void BgSendRaw(Stream s, MemoryStream ms)
        {
            byte[] b = ms.ToArray();
            s.Write(b, 0, b.Length);
            s.Flush();
        }

        private static void BgSendConnect(Stream s, string clientId)
        {
            var body = new MemoryStream();
            BgWriteUtf(body, "MQTT");
            body.WriteByte(4);          // уровень протокола 3.1.1
            body.WriteByte(2);          // clean session
            body.WriteByte(0); body.WriteByte(60); // keepalive 60 c
            BgWriteUtf(body, clientId);
            var pkt = new MemoryStream();
            pkt.WriteByte(0x10);
            BgWriteVarLen(pkt, (int)body.Length);
            byte[] bb = body.ToArray(); pkt.Write(bb, 0, bb.Length);
            BgSendRaw(s, pkt);
        }

        private static void BgSendSubscribe(Stream s, string topic)
        {
            var body = new MemoryStream();
            body.WriteByte(0); body.WriteByte(1); // packet id
            BgWriteUtf(body, topic);
            body.WriteByte(0); // qos 0
            var pkt = new MemoryStream();
            pkt.WriteByte(0x82);
            BgWriteVarLen(pkt, (int)body.Length);
            byte[] bb = body.ToArray(); pkt.Write(bb, 0, bb.Length);
            BgSendRaw(s, pkt);
        }

        private static void BgSendPing(Stream s)
        {
            try { s.Write(new byte[] { 0xC0, 0x00 }, 0, 2); s.Flush(); } catch { }
        }

        private static void BgSendPublish(Stream s, string topic, string payload, bool retain)
        {
            var body = new MemoryStream();
            BgWriteUtf(body, topic);
            byte[] pb = Encoding.UTF8.GetBytes(payload);
            body.Write(pb, 0, pb.Length);
            var pkt = new MemoryStream();
            pkt.WriteByte((byte)(0x30 | (retain ? 1 : 0)));
            BgWriteVarLen(pkt, (int)body.Length);
            byte[] bb = body.ToArray(); pkt.Write(bb, 0, bb.Length);
            BgSendRaw(s, pkt);
        }

        /* Присутствие «в сети»: только пока окно Telegram You открыто и не свёрнуто.
           Публикуем из лаунчера (нативный процесс не тормозит таймеры в отличие от Chromium),
           поэтому друзья видят «в сети», когда окно открыто, и «был(а) недавно», когда свёрнуто или закрыто. */
        private static void BgPublishPresence(Stream s, string digits)
        {
            try
            {
                bool online = _bgEnabled && _bgDigits == digits && _bgPresVisible && WinStateText() == "open";
                string payload = "{\"online\":" + (online ? "true" : "false") + ",\"ts\":" + BgNowMs() + "}";
                BgSendPublish(s, "tyou/2/pres/" + digits, payload, true);
                int cur = online ? 1 : 0;
                if (cur != _bgLastPresOnline) { _bgLastPresOnline = cur; UpdLog("bg presence online=" + (online ? "1" : "0")); }
            }
            catch { }
        }

        /* Чтение одного MQTT-пакета. null — соединение закрыто; пустой массив — таймаут до начала пакета. */
        private static byte[] BgReadPacket(Stream s)
        {
            int b0 = -1;
            try { b0 = s.ReadByte(); } catch (IOException) { return new byte[0]; }
            if (b0 < 0) return null;
            int mult = 1, rem = 0, cnt = 0;
            while (true)
            {
                int b = s.ReadByte();
                if (b < 0) return null;
                rem += (b & 127) * mult; mult *= 128; cnt++;
                if ((b & 128) == 0) break;
                if (cnt > 4) throw new IOException("bad mqtt length");
            }
            byte[] data = new byte[rem + 1];
            data[0] = (byte)b0;
            int off = 1, need = rem;
            while (need > 0)
            {
                int n = s.Read(data, off, need);
                if (n <= 0) return null;
                off += n; need -= n;
            }
            return data;
        }

        private static void BgHandlePublish(byte[] pkt)
        {
            try
            {
                // BgReadPacket возвращает [b0, тело пакета] без байтов remaining length
                int pos = 1;
                int qos = (pkt[0] >> 1) & 3;
                if (pos + 2 > pkt.Length) return;
                int tlen = (pkt[pos] << 8) | pkt[pos + 1]; pos += 2;
                if (pos + tlen > pkt.Length) return;
                string topic = Encoding.UTF8.GetString(pkt, pos, tlen); pos += tlen;
                if (qos > 0) pos += 2;
                if (!topic.StartsWith("tyou/2/in/", StringComparison.Ordinal)) return;
                int plen = pkt.Length - pos;
                if (plen <= 0) return;
                string payload = Encoding.UTF8.GetString(pkt, pos, plen);
                string action = BgJsonStr(payload, "action");
                if (action != "call" && action != "missed") return;
                string fromDigits = CleanDigits(BgJsonStr(payload, "fromDigits"));
                if (fromDigits.Length == 0) fromDigits = CleanDigits(BgJsonStr(payload, "from"));
                if (fromDigits.Length > 0 && fromDigits == _bgDigits) return;
                long t = BgJsonLong(payload, "time");
                long age = BgNowMs() - t;
                if (t <= 0 || age > 70000 || age < -120000) return;
                string callId = BgJsonStr(payload, "callId");
                string key = action + ":" + (callId.Length > 0 ? callId : BgJsonStr(payload, "id"));
                lock (_bgSeenLock)
                {
                    if (_bgSeen.Contains(key)) return;
                    if (_bgSeen.Count > 300) _bgSeen.Clear();
                    _bgSeen.Add(key);
                }
                if (FindAppWindow() != IntPtr.Zero) return; // окно открыто — уведомления шлёт само приложение
                string name = BgJsonStr(payload, "fromName");
                if (name.Length == 0) name = fromDigits.Length > 0 ? ("+" + fromDigits) : "Неизвестный";
                if (name.Length > 50) name = name.Substring(0, 50);
                if (action == "call")
                {
                    ShowNativeNotify(name + " звонит вам", "Входящий звонок в Telegram You — откройте приложение, чтобы ответить");
                }
                else
                {
                    ShowNativeNotify("Пропущенный звонок от " + name, "Telegram You — откройте приложение, чтобы перезвонить");
                }
                UpdLog("bg notify " + action + " from " + fromDigits + " key=" + key);
            }
            catch (Exception ex) { try { UpdLog("bg publish ERR " + ex.Message); } catch { } }
        }

        private static string BgJsonStr(string json, string key)
        {
            try
            {
                Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
                if (!m.Success) return "";
                string raw = m.Groups[1].Value;
                try { raw = Regex.Unescape(raw); } catch { }
                return raw;
            }
            catch { return ""; }
        }

        private static long BgJsonLong(string json, string key)
        {
            try
            {
                Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*(\\d+)");
                long v;
                if (m.Success && long.TryParse(m.Groups[1].Value, out v)) return v;
            }
            catch { }
            return 0;
        }

        private static void OpenAppFromTray()
        {
            try
            {
                if (FindAppWindow() != IntPtr.Zero) { FocusAppWindow(); return; }
                if (!string.IsNullOrEmpty(_launchExe) && !string.IsNullOrEmpty(_launchArgs))
                {
                    var psi = new ProcessStartInfo(_launchExe, _launchArgs)
                    {
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WorkingDirectory = _launchDir
                    };
                    Process.Start(psi);
                }
            }
            catch (Exception ex) { UpdLog("tray open ERR " + ex.Message); }
        }

        private static void WaitResident()
        {
            while (true) Thread.Sleep(60000);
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
                // Помощник автообновления: заменить установленный exe и перезапустить приложение.
                if (args.Length >= 3 && args[0] == "--apply-update") return ApplyUpdateFromHelper(args[1], args[2]) ? 0 : 1;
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
                        if (FocusAppWindow()) return 0;
                        // Лаунчер уже работает в трее — просим его открыть окно приложения.
                        for (int i = 0; i < 4; i++)
                        {
                            try
                            {
                                using (var wc = new WebClient())
                                {
                                    wc.Proxy = null;
                                    wc.DownloadString("http://127.0.0.1:47821/open");
                                    break;
                                }
                            }
                            catch { Thread.Sleep(350); }
                        }
                        return 0;
                    }

                    string data = Path.Combine(LocalAppData, "TelegramYou");
                    Directory.CreateDirectory(data);
                    string ud = Path.Combine(data, "WebView2");

                    // Выбор браузера: --browser=chrome|edge|opera|operagx|firefox|brave|yandex|vivaldi,
                    // либо файл %LOCALAPPDATA%\TelegramYou\browser.txt, иначе — первый найденный.
                    string pref = null;
                    bool debug = false;
                    bool afterUpdate = false;
                    for (int i = 0; i < args.Length; i++)
                    {
                        string a = args[i];
                        if (a == "--debug") debug = true;
                        else if (a == "--after-update") afterUpdate = true;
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

                    EnsureWindowsNotifications();
                    StartNotifyServer(exePath);
                    // Если окно приложения уже открыто (например, прошлый лаунчер был закрыт, а окно осталось) —
                    // просто поднимаем его и обслуживаем уведомления, не плодя второе окно без моста.
                    if (afterUpdate) CloseAppWindowForUpdate(); // закрываем старое окно со старым интерфейсом — откроем свежее
                    else if (FocusAppWindow()) { StartUpdateCheck(); WaitForProcessOrWindow(FindAppBrowserProcess()); WaitResident(); return 0; }
                    string exeArgs;
                    if (engine.IsFirefox)
                    {
                        string ffProfile = Path.Combine(data, "FirefoxProfile");
                        Directory.CreateDirectory(ffProfile);
                        exeArgs = "-no-remote -profile \"" + ffProfile + "\" -new-window \"" + url + "\"";
                    }
                    else
                    {
                        int winW = 1320, winH = 880;
                        try
                        {
                            var wa = Screen.PrimaryScreen.WorkingArea;
                            winW = Math.Min(1320, Math.Max(960, wa.Width - 60));
                            winH = Math.Min(880, Math.Max(560, wa.Height - 80));
                        }
                        catch { }
                        var sb = new StringBuilder();
                        if (!engine.IsOpera) sb.Append("--app=\"").Append(url).Append("\" ");
                        sb.Append("--user-data-dir=\"").Append(ud).Append("\" ");
                        sb.Append("--window-size=").Append(winW).Append(",").Append(winH).Append(" ");
                        sb.Append("--no-first-run --disable-sync --disable-background-networking ");
                        sb.Append("--no-default-browser-check --disable-component-update --disable-domain-reliability ");
                        if (engine.Name == "edge")
                            sb.Append("--disable-features=msEdgeFirstRunExperience,msImplicitSignin,msEdgeOnRamp,EdgeCollections,msEdgeShoppingAssist,EdgeWallet,EdgeSidebar,msEdgeCopilot ");
                        sb.Append("--disable-extensions ");
                        // Микрофон и звук звонка: окно --app не показывает запрос доступа к микрофону (а для file:// он и вовсе блокируется),
                        // поэтому заранее разрешаем доступ к реальному микрофону и автовоспроизведение звука.
                        sb.Append("--use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required --test-type ");
                        // Не даём Chromium замораживать и тормозить страницу, когда окно перекрыто другим окном или свёрнуто:
                        // иначе heartbeat присутствия и приём сообщений/звонков перестают работать, и друзья видят «был(а) недавно».
                        sb.Append("--disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding ");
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
                    // Запоминаем команду запуска: из трея окно можно будет открыть заново.
                    _launchExe = engine.Path;
                    _launchArgs = exeArgs;
                    _launchDir = appDir;
                    var child = Process.Start(psi);
                    if (child == null)
                    {
                        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                        return 0;
                    }
                    // В фоне проверяем обновления и сразу скачиваем новую версию
                    StartUpdateCheck();
                    // Ждём, пока пользователь закроет окно приложения. Дочерний процесс Edge может
                    // завершиться сразу, передав окно уже работающему процессу, поэтому ориентируемся на окно.
                    Process winProc = null;
                    for (int i = 0; i < 60 && winProc == null; i++)
                    {
                        Thread.Sleep(250);
                        winProc = FindAppBrowserProcess();
                    }
                    if (winProc != null) WaitForProcessOrWindow(winProc);
                    else
                    {
                        child.WaitForExit();
                        try { if (!child.HasExited) child.Kill(); } catch { }
                    }
                    // Окно закрыто — остаёмся в трее: фоновый слушатель ловит входящие звонки
                    // и показывает уведомления Windows, даже когда Telegram You закрыт.
                    WaitResident();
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
