// Desktop helper for Fynext. Written for the C# 5 compiler that ships with Windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace Fynext
{
    /// <summary>An answer that is not a failure of the program: ask the user, blocked, stopped.</summary>
    public class Refusal : Exception
    {
        public string Code;
        public string App;
        public string Title;
        public Refusal(string code, string message, string app, string title) : base(message) { Code = code; App = app; Title = title; }
    }

    public static class Host
    {
        // Typing here would run commands or open secrets behind the back of Fynext's approvals.
        static readonly HashSet<string> Blocked = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "windowsterminal", "openconsole", "conhost", "cmd", "powershell", "pwsh", "powershell_ise", "wt", "wezterm-gui", "alacritty", "mintty", "hyper", "tabby",
            "conemu", "conemu64", "kitty", "putty", "wsl", "wslhost", "ubuntu", "keepass", "keepassxc", "1password", "bitwarden", "lastpass", "dashlane", "nordpass", "protonpass",
            "credentialuibroker", "consent", "logonui", "lockapp", "sechealthui", "securityhealthhost", "regedit", "mmc", "taskmgr", "searchhost", "searchapp", "searchui",
            "startmenuexperiencehost", "powertoys.powerlauncher", "powertoys.cmdpal.ui"
        };
        // Useful programs in which text or Enter can start other programs: the user confirms each time.
        static readonly HashSet<string> Strict = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "explorer", "systemsettings", "code", "code - insiders", "cursor", "windsurf", "devenv", "idea64", "pycharm64", "webstorm64", "rider64", "studio64", "sublime_text", "notepad++"
        };
        static readonly HashSet<string> Terminals = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "windowsterminal", "openconsole", "conhost", "cmd", "powershell", "pwsh", "wezterm-gui", "alacritty", "mintty", "hyper", "tabby", "conemu", "conemu64", "code", "cursor"
        };

        static IntPtr home = IntPtr.Zero;
        static IntPtr target = IntPtr.Zero;
        static double scale = 1;
        static int originX;
        static int originY;
        static int shotWidth;
        static int shotHeight;
        static uint injectedAt;
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        public static void Run()
        {
            try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); }
            catch (EntryPointNotFoundException) { try { SetProcessDPIAware(); } catch (EntryPointNotFoundException) { } }
            var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
            output.AutoFlush = true;
            output.WriteLine("{\"ready\":true}");
            string line;
            while ((line = input.ReadLine()) != null)
            {
                if (line.Trim().Length == 0) continue;
                var answer = new Dictionary<string, object>();
                try
                {
                    var request = Json.Deserialize<Dictionary<string, object>>(line);
                    answer["id"] = request["id"];
                    answer["result"] = Handle(request);
                }
                catch (Refusal refusal)
                {
                    answer["refusal"] = new Dictionary<string, object> { { "code", refusal.Code }, { "message", refusal.Message }, { "app", refusal.App }, { "title", refusal.Title } };
                }
                catch (Exception error)
                {
                    answer["error"] = (error is TargetInvocationException && error.InnerException != null ? error.InnerException : error).Message;
                }
                output.WriteLine(Json.Serialize(answer));
            }
        }

        static object Handle(Dictionary<string, object> r)
        {
            switch (Text(r, "op"))
            {
                case "home": home = GetForegroundWindow(); return Describe(home);
                case "return": if (home != IntPtr.Zero && IsWindow(home)) Activate(home); return true;
                case "windows": return Windows();
                case "apps": return Apps();
                case "open": return Open(Text(r, "app"));
                case "focus": return Focus(r);
                case "screenshot": return Screenshot(Text(r, "window"));
                case "elements": return Elements(Text(r, "window"));
                case "click": case "double_click": case "right_click": case "move": case "drag": case "scroll": return Mouse(r);
                case "type": case "key": return Keyboard(r);
                default: throw new InvalidOperationException("Unknown action.");
            }
        }

        // ---- Windows ------------------------------------------------------------

        static string Text(Dictionary<string, object> r, string key)
        {
            object value;
            return r.TryGetValue(key, out value) && value != null ? Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) : "";
        }

        static int Number(Dictionary<string, object> r, string key)
        {
            object value;
            if (!r.TryGetValue(key, out value) || value == null) throw new InvalidOperationException("Missing " + key + ".");
            return (int)Math.Round(Convert.ToDouble(value, System.Globalization.CultureInfo.InvariantCulture));
        }

        static string AppOf(IntPtr window)
        {
            uint pid;
            GetWindowThreadProcessId(window, out pid);
            string name = NameOf(pid);
            if (!name.Equals("ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) return name;
            // Store apps live inside a frame that belongs to Windows.
            string inner = name;
            EnumChildWindows(window, delegate(IntPtr child, IntPtr state)
            {
                uint childPid;
                GetWindowThreadProcessId(child, out childPid);
                if (childPid == pid) return true;
                inner = NameOf(childPid);
                return false;
            }, IntPtr.Zero);
            return inner;
        }

        static string NameOf(uint pid)
        {
            try { using (var process = Process.GetProcessById((int)pid)) return process.ProcessName; }
            catch (Exception) { return "unknown"; }
        }

        static string TitleOf(IntPtr window)
        {
            var text = new StringBuilder(300);
            GetWindowText(window, text, text.Capacity);
            return text.ToString();
        }

        static Rectangle RectOf(IntPtr window)
        {
            RECT rect;
            // The visible frame, without the invisible border of Windows 10 and 11.
            if (DwmGetWindowAttribute(window, 9, out rect, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(window, out rect);
            return Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
        }

        static Dictionary<string, object> Describe(IntPtr window)
        {
            Rectangle rect = RectOf(window);
            return new Dictionary<string, object> {
                { "window", window.ToInt64().ToString() }, { "app", AppOf(window) }, { "title", TitleOf(window) }, { "active", GetForegroundWindow() == window },
                { "minimized", IsIconic(window) }, { "width", rect.Width }, { "height", rect.Height }
            };
        }

        static object Windows()
        {
            var list = new List<object>();
            EnumWindows(delegate(IntPtr window, IntPtr state)
            {
                int cloaked;
                if (!IsWindowVisible(window) || TitleOf(window).Length == 0) return true;
                if (DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
                if ((GetWindowLong(window, -20) & 0x80) != 0) return true;
                list.Add(Describe(window));
                return list.Count < 60;
            }, IntPtr.Zero);
            return list;
        }

        static IntPtr Find(string id)
        {
            long value;
            if (!long.TryParse(id, out value) || !IsWindow(new IntPtr(value))) throw new InvalidOperationException("This window no longer exists. List the windows again.");
            return new IntPtr(value);
        }

        static void Activate(IntPtr window)
        {
            if (IsIconic(window)) ShowWindow(window, 9);
            if (GetForegroundWindow() == window) return;
            uint ignored;
            uint own = GetCurrentThreadId();
            uint front = GetWindowThreadProcessId(GetForegroundWindow(), out ignored);
            // Windows lets only the active program pass the focus on, so borrow its input queue.
            bool joined = front != 0 && front != own && AttachThreadInput(own, front, true);
            try { BringWindowToTop(window); SetForegroundWindow(window); }
            finally { if (joined) AttachThreadInput(own, front, false); }
            for (int i = 0; i < 20 && GetForegroundWindow() != window; i++) Thread.Sleep(25);
        }

        static object Focus(Dictionary<string, object> r)
        {
            IntPtr window = Find(Text(r, "window"));
            Permit(window, r, false);
            Activate(window);
            target = window;
            return Describe(window);
        }

        static object Apps()
        {
            var list = new List<object>();
            Type type = Type.GetTypeFromProgID("Shell.Application");
            object shell = Activator.CreateInstance(type);
            object folder = Call(shell, "NameSpace", "shell:AppsFolder");
            object items = Call(folder, "Items");
            int count = Convert.ToInt32(Get(items, "Count"));
            for (int i = 0; i < count; i++)
            {
                object item = Call(items, "Item", i);
                list.Add(new Dictionary<string, object> { { "name", Convert.ToString(Get(item, "Name")) }, { "id", Convert.ToString(Get(item, "Path")) } });
            }
            return list;
        }

        static object Call(object item, string name, params object[] values) { return item.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, item, values); }
        static object Get(object item, string name) { return item.GetType().InvokeMember(name, BindingFlags.GetProperty, null, item, null); }

        static object Open(string id)
        {
            if (id.Length == 0 || id.IndexOf('"') >= 0) throw new InvalidOperationException("Unknown app.");
            IntPtr before = GetForegroundWindow();
            string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            using (Process.Start(new ProcessStartInfo(explorer, "\"shell:AppsFolder\\" + id + "\"") { UseShellExecute = false })) { }
            for (int i = 0; i < 80; i++)
            {
                Thread.Sleep(100);
                IntPtr now = GetForegroundWindow();
                if (now != before && now != IntPtr.Zero && TitleOf(now).Length > 0)
                {
                    Thread.Sleep(500);
                    now = GetForegroundWindow();
                    if (!Blocked.Contains(AppOf(now))) target = now;
                    return Describe(now);
                }
            }
            return new Dictionary<string, object> { { "title", "" } };
        }

        // ---- Seeing -------------------------------------------------------------

        /// <summary>Fynext's own terminal must not cover the program that is being used.</summary>
        static void ShowTarget()
        {
            if (target != IntPtr.Zero && IsWindow(target) && GetForegroundWindow() != target && Terminals.Contains(AppOf(GetForegroundWindow()))) { Activate(target); Thread.Sleep(150); }
        }

        static object Screenshot(string windowId)
        {
            Rectangle area;
            if (windowId.Length > 0)
            {
                IntPtr window = Find(windowId);
                if (Blocked.Contains(AppOf(window))) throw new Refusal("blocked", "This program is off limits.", AppOf(window), TitleOf(window));
                Activate(window);
                Thread.Sleep(200);
                target = window;
                area = Rectangle.Intersect(RectOf(window), System.Windows.Forms.SystemInformation.VirtualScreen);
            }
            else { ShowTarget(); area = System.Windows.Forms.Screen.PrimaryScreen.Bounds; }
            if (area.Width < 1 || area.Height < 1) throw new InvalidOperationException("There is nothing to see.");
            double factor = Math.Min(1.0, Math.Min(1280.0 / area.Width, 1000.0 / area.Height));
            int width = Math.Max(1, (int)(area.Width * factor));
            int height = Math.Max(1, (int)(area.Height * factor));
            using (var full = new Bitmap(area.Width, area.Height, PixelFormat.Format24bppRgb))
            using (var small = new Bitmap(width, height, PixelFormat.Format24bppRgb))
            using (var data = new MemoryStream())
            {
                using (var graphics = Graphics.FromImage(full)) graphics.CopyFromScreen(area.Location, Point.Empty, area.Size);
                using (var graphics = Graphics.FromImage(small))
                {
                    graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    graphics.DrawImage(full, new Rectangle(0, 0, width, height));
                }
                small.Save(data, ImageFormat.Png);
                if (data.Length > 3500000) { data.SetLength(0); small.Save(data, ImageFormat.Jpeg); }
                scale = factor; originX = area.X; originY = area.Y; shotWidth = width; shotHeight = height;
                IntPtr front = GetForegroundWindow();
                return new Dictionary<string, object> { { "data", Convert.ToBase64String(data.ToArray()) }, { "width", width }, { "height", height }, { "app", AppOf(front) }, { "title", TitleOf(front) } };
            }
        }

        static object Elements(string windowId)
        {
            IntPtr window = windowId.Length > 0 ? Find(windowId) : target != IntPtr.Zero && IsWindow(target) ? target : GetForegroundWindow();
            string app = AppOf(window);
            if (Blocked.Contains(app)) throw new Refusal("blocked", "This program is off limits.", app, TitleOf(window));
            target = window;
            // Coordinates refer to the latest screenshot, or to the whole screen before the first one.
            if (shotWidth == 0) { Rectangle screen = System.Windows.Forms.Screen.PrimaryScreen.Bounds; scale = Math.Min(1.0, Math.Min(1280.0 / screen.Width, 1000.0 / screen.Height)); originX = screen.X; originY = screen.Y; shotWidth = (int)(screen.Width * scale); shotHeight = (int)(screen.Height * scale); }
            var list = new List<object>();
            var watch = Stopwatch.StartNew();
            var queue = new Queue<AutomationElement>();
            queue.Enqueue(AutomationElement.FromHandle(window));
            int seen = 0;
            while (queue.Count > 0 && list.Count < 150 && seen < 2500 && watch.ElapsedMilliseconds < 6000)
            {
                AutomationElement element = queue.Dequeue();
                seen++;
                try
                {
                    AutomationElement.AutomationElementInformation info = element.Current;
                    var box = info.BoundingRectangle;
                    if (info.IsOffscreen && seen > 1) continue;
                    if (!box.IsEmpty && box.Width > 1 && box.Height > 1 && (info.Name.Length > 0 || info.IsKeyboardFocusable))
                    {
                        int x = (int)Math.Round((box.X + box.Width / 2 - originX) * scale);
                        int y = (int)Math.Round((box.Y + box.Height / 2 - originY) * scale);
                        string type = info.ControlType.ProgrammaticName.Replace("ControlType.", "");
                        if (seen > 1 && type != "Pane" && type != "Group")
                        {
                            var entry = new Dictionary<string, object> { { "type", type }, { "name", Cut(info.Name) }, { "x", x }, { "y", y } };
                            if (info.IsPassword) entry["password"] = true;
                            else { string value = ValueOf(element); if (value.Length > 0 && value != info.Name) entry["value"] = Cut(value); }
                            if (!info.IsEnabled) entry["disabled"] = true;
                            if (info.HasKeyboardFocus) entry["focused"] = true;
                            list.Add(entry);
                        }
                    }
                    for (AutomationElement child = TreeWalker.ControlViewWalker.GetFirstChild(element); child != null; child = TreeWalker.ControlViewWalker.GetNextSibling(child)) queue.Enqueue(child);
                }
                catch (ElementNotAvailableException) { }
                catch (COMException) { }
            }
            return new Dictionary<string, object> { { "app", app }, { "title", TitleOf(window) }, { "elements", list }, { "more", queue.Count > 0 } };
        }

        static string Cut(string value) { value = value.Replace('\r', ' ').Replace('\n', ' ').Trim(); return value.Length > 120 ? value.Substring(0, 119) + "…" : value; }

        static string ValueOf(AutomationElement element)
        {
            object pattern;
            return element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern) ? ((ValuePattern)pattern).Current.Value ?? "" : "";
        }

        // ---- Rules --------------------------------------------------------------

        static void Permit(IntPtr window, Dictionary<string, object> r, bool strictAction)
        {
            string app = AppOf(window);
            string title = TitleOf(window);
            // Its own window above all: Fynext must never answer its own questions.
            if (window == home || app == "unknown" || app == "Idle" || Blocked.Contains(app)) throw new Refusal("blocked", "This program is off limits.", app, title);
            if (strictAction && Strict.Contains(app))
            {
                if (!Text(r, "confirm").Equals(app, StringComparison.OrdinalIgnoreCase)) throw new Refusal("confirm", "The user has to confirm this action.", app, title);
                return;
            }
            object allowed;
            if (r.TryGetValue("allowed", out allowed) && allowed is System.Collections.IEnumerable)
                foreach (object item in (System.Collections.IEnumerable)allowed) if (app.Equals(Convert.ToString(item), StringComparison.OrdinalIgnoreCase)) return;
            throw new Refusal("ask", "The user has not allowed this program yet.", app, title);
        }

        /// <summary>The user always comes first: wait while they use the mouse or keyboard.</summary>
        static void Yield()
        {
            POINT point;
            var watch = Stopwatch.StartNew();
            while (true)
            {
                if (GetCursorPos(out point) && point.X >= 0 && point.Y >= 0 && point.X < 3 && point.Y < 3) throw new Refusal("stopped", "The user stopped computer control with the mouse in the top left corner.", "", "");
                var info = new LASTINPUTINFO { Size = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
                if (!GetLastInputInfo(ref info)) return;
                bool own = injectedAt != 0 && unchecked((int)(info.Time - injectedAt)) <= 150;
                if (own || unchecked(GetTickCount() - info.Time) > 1000) return;
                if (watch.ElapsedMilliseconds > 20000) throw new Refusal("user", "The user is using the computer. Try again in a moment.", "", "");
                Thread.Sleep(100);
            }
        }

        static void Sent() { Thread.Sleep(40); injectedAt = GetTickCount(); }

        // ---- Mouse --------------------------------------------------------------

        static Point ToScreen(int x, int y)
        {
            if (shotWidth == 0) throw new InvalidOperationException("Take a screenshot or list the elements first.");
            if (x < 0 || y < 0 || x >= shotWidth || y >= shotHeight) throw new InvalidOperationException("The point lies outside the last screenshot (" + shotWidth + "×" + shotHeight + ").");
            var point = new Point(originX + (int)Math.Round(x / scale), originY + (int)Math.Round(y / scale));
            // The corner itself is the user's stop switch.
            if (point.X < 6 && point.Y < 6) point = new Point(6, 6);
            return point;
        }

        static IntPtr WindowAt(Point point)
        {
            return GetAncestor(WindowFromPoint(new POINT { X = point.X, Y = point.Y }), 2);
        }

        static object Mouse(Dictionary<string, object> r)
        {
            string op = Text(r, "op");
            Point point = ToScreen(Number(r, "x"), Number(r, "y"));
            Point end = op == "drag" ? ToScreen(Number(r, "to_x"), Number(r, "to_y")) : point;
            Yield();
            if (target != IntPtr.Zero && IsWindow(target) && Terminals.Contains(AppOf(WindowAt(point))) && RectOf(target).Contains(point)) { Activate(target); Thread.Sleep(150); }
            IntPtr window = WindowAt(point);
            Permit(window, r, op == "double_click");
            if (op == "drag") Permit(WindowAt(end), r, false);
            SetCursorPos(point.X, point.Y);
            Thread.Sleep(40);
            // Something may have opened in between.
            if (WindowAt(point) != window) Permit(WindowAt(point), r, op == "double_click");
            if (op == "click") Button(0x0002, 0x0004);
            else if (op == "right_click") Button(0x0008, 0x0010);
            else if (op == "double_click") { Button(0x0002, 0x0004); Thread.Sleep(60); Button(0x0002, 0x0004); }
            else if (op == "scroll")
            {
                int amount = Math.Max(-20, Math.Min(20, Number(r, "amount")));
                for (int i = 0; i < Math.Abs(amount); i++) { Send(MouseInput(0x0800, amount > 0 ? -120 : 120)); Thread.Sleep(15); }
            }
            else if (op == "drag")
            {
                Send(MouseInput(0x0002, 0));
                for (int i = 1; i <= 20; i++) { SetCursorPos(point.X + (end.X - point.X) * i / 20, point.Y + (end.Y - point.Y) * i / 20); Thread.Sleep(15); }
                Send(MouseInput(0x0004, 0));
            }
            Sent();
            target = window;
            return Describe(window);
        }

        static void Button(uint down, uint up) { Send(MouseInput(down, 0)); Thread.Sleep(30); Send(MouseInput(up, 0)); }

        // ---- Keyboard -----------------------------------------------------------

        static readonly Dictionary<string, ushort> Keys = new Dictionary<string, ushort>(StringComparer.OrdinalIgnoreCase) {
            { "enter", 0x0D }, { "return", 0x0D }, { "tab", 0x09 }, { "esc", 0x1B }, { "escape", 0x1B }, { "space", 0x20 }, { "backspace", 0x08 }, { "delete", 0x2E }, { "insert", 0x2D },
            { "home", 0x24 }, { "end", 0x23 }, { "pageup", 0x21 }, { "pagedown", 0x22 }, { "left", 0x25 }, { "up", 0x26 }, { "right", 0x27 }, { "down", 0x28 },
            { "ctrl", 0x11 }, { "control", 0x11 }, { "shift", 0x10 }, { "alt", 0x12 }
        };

        static List<ushort> Combination(string text)
        {
            var codes = new List<ushort>();
            foreach (string part in text.Split('+'))
            {
                string name = part.Trim();
                ushort code;
                int number;
                if (Keys.TryGetValue(name, out code)) codes.Add(code);
                else if (name.Length == 1 && (char.IsDigit(name[0]) || (char.ToUpperInvariant(name[0]) >= 'A' && char.ToUpperInvariant(name[0]) <= 'Z'))) codes.Add((ushort)char.ToUpperInvariant(name[0]));
                else if (name.Length > 1 && (name[0] == 'f' || name[0] == 'F') && int.TryParse(name.Substring(1), out number) && number >= 1 && number <= 12) codes.Add((ushort)(0x6F + number));
                else throw new InvalidOperationException("The key \"" + name + "\" is not available. The Windows key is not allowed; use open to start apps.");
            }
            bool ctrl = codes.Contains(0x11), alt = codes.Contains(0x12), escape = codes.Contains(0x1B);
            // These leave the current program: the start menu, the task manager, the window list.
            if (escape && (ctrl || alt) || alt && codes.Contains(0x09) || ctrl && alt && codes.Contains(0x2E)) throw new InvalidOperationException("This key combination is not allowed.");
            return codes;
        }

        static object Keyboard(Dictionary<string, object> r)
        {
            bool typing = Text(r, "op") == "type";
            string text = Text(r, "text").Replace("\r\n", "\n");
            List<ushort> codes = typing ? null : Combination(text);
            if (typing && (text.Length == 0 || text.Length > 5000)) throw new InvalidOperationException("Give between 1 and 5000 characters.");
            Yield();
            ShowTarget();
            IntPtr window = GetForegroundWindow();
            Permit(window, r, true);
            if (typing)
            {
                bool secret = false;
                try { AutomationElement focused = AutomationElement.FocusedElement; secret = focused != null && focused.Current.IsPassword; }
                catch (ElementNotAvailableException) { }
                catch (COMException) { }
                if (secret) throw new Refusal("password", "This is a password field. Only the user may fill it in.", AppOf(window), TitleOf(window));
                for (int i = 0; i < text.Length; i++)
                {
                    // Text must not land in a window that pops up halfway through.
                    if (i % 20 == 0 && GetForegroundWindow() != window) throw new Refusal("user", "Another window came to the front after " + i + " characters.", AppOf(GetForegroundWindow()), "");
                    if (text[i] == '\n') { Send(KeyInput(0x0D, 0, 0)); Send(KeyInput(0x0D, 0, 2)); }
                    else if (text[i] == '\t') { Send(KeyInput(0x09, 0, 0)); Send(KeyInput(0x09, 0, 2)); }
                    else { Send(KeyInput(0, text[i], 4)); Send(KeyInput(0, text[i], 6)); }
                    Thread.Sleep(4);
                }
            }
            else
            {
                foreach (ushort code in codes) Send(KeyInput(code, 0, Extended(code)));
                Thread.Sleep(30);
                for (int i = codes.Count - 1; i >= 0; i--) Send(KeyInput(codes[i], 0, 2 | Extended(codes[i])));
            }
            Sent();
            target = window;
            return Describe(GetForegroundWindow());
        }

        static uint Extended(ushort code) { return code >= 0x21 && code <= 0x2E && code != 0x2C ? 1u : 0u; }

        // ---- Win32 --------------------------------------------------------------

        static void Send(INPUT input)
        {
            if (SendInput(1, new[] { input }, Marshal.SizeOf(typeof(INPUT))) != 1) throw new InvalidOperationException("Windows refused the input. The program may be running as administrator.");
        }

        static INPUT MouseInput(uint flags, int wheel)
        {
            var input = new INPUT { Type = 0 };
            input.Data.Mouse = new MOUSEINPUT { Flags = flags, MouseData = unchecked((uint)wheel) };
            return input;
        }

        static INPUT KeyInput(ushort key, int character, uint flags)
        {
            var input = new INPUT { Type = 1 };
            input.Data.Keyboard = new KEYBDINPUT { Key = key, Scan = (flags & 4) != 0 ? (ushort)character : (ushort)MapVirtualKey(key, 0), Flags = flags };
            return input;
        }

        [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
        [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint Size; public uint Time; }
        [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int X; public int Y; public uint MouseData; public uint Flags; public uint Time; public IntPtr Extra; }
        [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort Key; public ushort Scan; public uint Flags; public uint Time; public IntPtr Extra; }
        [StructLayout(LayoutKind.Explicit)] struct INPUTDATA { [FieldOffset(0)] public MOUSEINPUT Mouse; [FieldOffset(0)] public KEYBDINPUT Keyboard; }
        [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint Type; public INPUTDATA Data; }
        delegate bool WindowCallback(IntPtr window, IntPtr state);

        [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr window);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr state);
        [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, WindowCallback callback, IntPtr state);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window, int index);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
        [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
        [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
        [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
        [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT point);
        [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO info);
        [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
        [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
        [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
        [DllImport("kernel32.dll")] static extern uint GetTickCount();
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out RECT value, int size);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
    }
}
