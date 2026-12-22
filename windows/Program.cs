// Elsewhere for Windows: the whole game in one .exe.
//
// The game's web files are embedded in the program and shown in a plain window by WebView2,
// the browser engine that comes with Windows. Nothing is installed and no server runs.
// If a PC has no WebView2, the game opens in the default browser instead.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Elsewhere
{
    static class Program
    {
        // Saved progress and the browser engine's own files.
        public static readonly string DataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Elsewhere");

        [STAThread]
        static void Main()
        {
            // The WebView2 library is embedded as well, so the game stays a single file.
            AppDomain.CurrentDomain.AssemblyResolve += (_, e) =>
                new AssemblyName(e.Name).Name == "Microsoft.Web.WebView2.Core"
                    ? Assembly.Load(Read("lib/Microsoft.Web.WebView2.Core.dll")) : null;
            Application.EnableVisualStyles();
            Start();
        }

        // Separate from Main so .NET only looks for the WebView2 library once the handler above is in place.
        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Start() => Application.Run(new GameWindow());

        /// <summary>Contents of an embedded file, or null if there is no such file.</summary>
        public static byte[] Read(string name)
        {
            using var file = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
            if (file == null) return null;
            using var copy = new MemoryStream();
            file.CopyTo(copy);
            return copy.ToArray();
        }
    }

    sealed class GameWindow : Form
    {
        const string Home = "https://elsewhere.example/"; // a reserved name: requests to it are answered below, never sent

        CoreWebView2Controller view;
        bool fullscreen;
        FormWindowState windowed;

        public GameWindow()
        {
            Text = "Elsewhere";
            Icon = new Icon(new MemoryStream(Program.Read("elsewhere.ico")));
            BackColor = Color.FromArgb(7, 7, 12);
            MinimumSize = new Size(640, 420);
            ClientSize = new Size(1280, 720);
            StartPosition = FormStartPosition.CenterScreen;
            WindowState = FormWindowState.Maximized;
        }

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            try
            {
                await StartGame();
            }
            catch (Exception)
            {
                if (IsDisposed) return; // closed while it was still starting
                PlayInBrowser();
                Close();
            }
        }

        async Task StartGame()
        {
            Directory.CreateDirectory(Program.DataDir);
            UnpackIfChanged("lib/WebView2Loader.dll", Path.Combine(Program.DataDir, "WebView2Loader.dll"));
            CoreWebView2Environment.SetLoaderDllFolderPath(Program.DataDir);

            // On laptops with two graphics chips, ask for the fast one.
            var options = new CoreWebView2EnvironmentOptions("--force_high_performance_gpu");
            var engine = await CoreWebView2Environment.CreateAsync(null, Program.DataDir, options);
            view = await engine.CreateCoreWebView2ControllerAsync(Handle);
            view.DefaultBackgroundColor = BackColor;
            view.Bounds = ClientRectangle;
            view.AcceleratorKeyPressed += OnKey;

            var page = view.CoreWebView2;
            page.Settings.AreBrowserAcceleratorKeysEnabled = false; // no reload, find or print by accident
            page.Settings.AreDefaultContextMenusEnabled = false;
            page.Settings.AreDevToolsEnabled = false;
            page.Settings.IsStatusBarEnabled = false;
            page.Settings.IsZoomControlEnabled = false;
            page.AddWebResourceRequestedFilter(Home + "*", CoreWebView2WebResourceContext.All);
            page.WebResourceRequested += (_, request) =>
            {
                string name = new Uri(request.Request.Uri).AbsolutePath.TrimStart('/');
                byte[] file = Program.Read("game/" + name);
                string type = name.EndsWith(".js") ? "text/javascript" : "text/html";
                request.Response = file == null
                    ? engine.CreateWebResourceResponse(null, 404, "Not Found", "")
                    : engine.CreateWebResourceResponse(new MemoryStream(file), 200, "OK", $"Content-Type: {type}; charset=utf-8");
            };
            page.Navigate(Home + "index.html");
            view.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        }

        // F11 or Alt+Enter: fullscreen on and off.
        void OnKey(object sender, CoreWebView2AcceleratorKeyPressedEventArgs key)
        {
            if (key.KeyEventKind != CoreWebView2KeyEventKind.KeyDown && key.KeyEventKind != CoreWebView2KeyEventKind.SystemKeyDown) return;
            bool altEnter = key.VirtualKey == (uint)Keys.Enter && key.PhysicalKeyStatus.IsMenuKeyDown != 0;
            if (key.VirtualKey != (uint)Keys.F11 && !altEnter) return;
            key.Handled = true;
            if (key.PhysicalKeyStatus.WasKeyDown == 0) ToggleFullscreen();
        }

        void ToggleFullscreen()
        {
            fullscreen = !fullscreen;
            if (fullscreen)
            {
                windowed = WindowState;
                WindowState = FormWindowState.Normal; // a window that is already maximized would stay behind the taskbar
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Maximized;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                WindowState = windowed;
            }
        }

        // ---------- keep the page fitted to the window ----------
        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (view == null) return;
            view.IsVisible = WindowState != FormWindowState.Minimized; // minimized: stop drawing
            if (view.IsVisible) view.Bounds = ClientRectangle;
        }

        protected override void OnMove(EventArgs e)
        {
            base.OnMove(e);
            view?.NotifyParentWindowPositionChanged();
        }

        protected override void OnActivated(EventArgs e)
        {
            base.OnActivated(e);
            view?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            view?.Close();
            view = null;
            base.OnFormClosed(e);
        }

        // ---------- a dark title bar to match the game ----------
        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int on = 1;
            DwmSetWindowAttribute(Handle, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, ref on, sizeof(int));
        }

        // ---------- files on disk ----------
        static void UnpackIfChanged(string name, string path)
        {
            byte[] file = Program.Read(name);
            if (File.Exists(path) && File.ReadAllBytes(path).SequenceEqual(file)) return;
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllBytes(path, file);
        }

        static void PlayInBrowser()
        {
            foreach (string name in Assembly.GetExecutingAssembly().GetManifestResourceNames().Where(n => n.StartsWith("game/")))
                UnpackIfChanged(name, Path.Combine(Program.DataDir, name.Replace('/', '\\')));
            Process.Start(Path.Combine(Program.DataDir, "game", "index.html"));
        }
    }
}
