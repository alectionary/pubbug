using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using System.Reflection;

[assembly: AssemblyTitle("PubBug Companion")]
[assembly: AssemblyProduct("PubBug Companion")]
[assembly: AssemblyVersion("1.1.0.0")]

sealed class Companion : Form {
    readonly string folder = AppDomain.CurrentDomain.BaseDirectory;
    readonly NotifyIcon tray = new NotifyIcon();
    readonly Label status = new Label();
    readonly Label codeLabel = new Label();
    readonly Button signIn = new Button();
    readonly Button studio = new Button();
    string pairingCode = "";
    Process service;
    Process login;
    bool quitting;
    static readonly string instanceName = @"Local\PubBugCompanionWindow";
    static readonly string wakeName = @"Local\PubBugCompanionShow";
    EventWaitHandle wake, quitSignal;
    RegisteredWaitHandle listener;

    [STAThread]
    static void Main(string[] args) {
        if(args.Length==1 && args[0]=="--quit") {
            try { using(var signal=EventWaitHandle.OpenExisting(@"Local\PubBugCompanionQuit")) signal.Set(); }
            catch(WaitHandleCannotBeOpenedException){}
            return;
        }
        bool first;
        using (var mutex = new Mutex(true, instanceName, out first)) {
            if (!first) {
                try { using (var wake = EventWaitHandle.OpenExisting(wakeName)) wake.Set(); }
                catch (WaitHandleCannotBeOpenedException) {}
                return;
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var app = new Companion()) Application.Run(app);
            GC.KeepAlive(mutex);
        }
    }

    Companion() {
        Text = "PubBug Companion";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10);
        BackColor = Color.FromArgb(246,245,241);
        ForeColor = Color.FromArgb(20,20,19);
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        ClientSize = new Size(480,288);
        var title = new Label {Text="PubBug",Font=new Font("Segoe UI",22,FontStyle.Bold),Location=new Point(24,18),Size=new Size(424,46)};
        status.SetBounds(26,76,425,66);
        status.Text = "Starting your local companion…";
        signIn.Text = "Sign in with ChatGPT";
        signIn.SetBounds(28,154,204,44);
        signIn.FlatStyle = FlatStyle.Flat;
        signIn.BackColor = Color.FromArgb(47,92,240);
        signIn.ForeColor = Color.White;
        signIn.Click += delegate { Login(); };
        studio.Text = "Open Agent Studio";
        studio.SetBounds(244,154,204,44);
        studio.Click += delegate { OpenStudio(); };
        studio.Enabled = signIn.Enabled = false;
        var hint = new Label {Text="Closing this window keeps PubBug in the system tray. Choose Quit from its menu to disconnect.",Location=new Point(26,214),Size=new Size(425,40),ForeColor=Color.FromArgb(87,86,79)};
        codeLabel.SetBounds(26,256,425,24);
        codeLabel.Font = new Font("Consolas", 10, FontStyle.Bold);
        codeLabel.Text = "";
        Controls.AddRange(new Control[]{title,status,signIn,studio,hint,codeLabel});
        var menu = new ContextMenuStrip();
        menu.Items.Add("Show PubBug",null,delegate { Reveal(); });
        menu.Items.Add("Open Agent Studio",null,delegate { if(studio.Enabled) OpenStudio(); });
        menu.Items.Add("Quit",null,delegate { quitting=true; Close(); });
        tray.Icon = Icon;
        tray.Text = Text;
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += delegate { Reveal(); };
        tray.Visible = true;
        Shown += delegate { StartService(); };
    }

    void Reveal() { Show(); WindowState=FormWindowState.Normal; Activate(); }
    void OpenStudio() {
        var target = pairingCode.Length == 6
            ? "https://pubbug.org/studio#pair=" + pairingCode
            : "https://pubbug.org/studio";
        try {
            Process.Start(new ProcessStartInfo(target){UseShellExecute=true});
            Hide();
        } catch { status.Text="Open https://pubbug.org/studio in your browser."; }
    }
    Process Tool(string name,string args) {
        var info = new ProcessStartInfo(Path.Combine(folder,name+".exe"),args);
        info.WorkingDirectory = folder;
        info.UseShellExecute=false;
        info.CreateNoWindow=true;
        info.RedirectStandardInput=true;
        var userHome = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        info.EnvironmentVariables["PATH"] = string.Join(";", new[] {
            folder,
            Path.Combine(userHome, ".local", "bin"),
            Path.Combine(userHome, ".grok", "bin"),
            Path.Combine(userHome, ".opencode", "bin"),
            Path.Combine(userHome, ".bun", "bin"),
            Path.Combine(appData, "npm"),
            Environment.GetEnvironmentVariable("PATH") ?? ""
        });
        foreach(string key in new[]{"NODE_OPTIONS","NODE_PATH"}) info.EnvironmentVariables.Remove(key);
        return new Process { StartInfo=info, EnableRaisingEvents=true };
    }
    void StartService() {
        quitSignal = new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\PubBugCompanionQuit");
        ThreadPool.RegisterWaitForSingleObject(quitSignal,delegate { BeginInvoke(new Action(delegate { quitting=true; Close(); })); },null,-1,true);
        wake = new EventWaitHandle(false,EventResetMode.AutoReset,wakeName);
        listener = ThreadPool.RegisterWaitForSingleObject(wake,delegate { if(!quitting) BeginInvoke(new Action(Reveal)); },null,-1,false);
        service = Tool("node","studio.mjs --desktop");
        service.StartInfo.RedirectStandardOutput=true;
        service.OutputDataReceived += delegate(object sender,DataReceivedEventArgs e) {
            if(e.Data==null || quitting) return;
            var rotated = e.Data.IndexOf("Pairing code rotated: ", StringComparison.Ordinal);
            var marker = rotated >= 0 ? rotated + 22 : e.Data.IndexOf("Pairing code: ", StringComparison.Ordinal) + 14;
            if(rotated >= 0 || marker >= 14) {
                var raw = e.Data.Substring(marker);
                var code = raw.Length >= 6 ? raw.Substring(0, 6) : raw.Trim();
                BeginInvoke(new Action(delegate {
                    pairingCode = code;
                    codeLabel.Text = "Pairing code: " + pairingCode + " (auto-pairs on launch)";
                }));
            }
            if(e.Data.StartsWith("Open https://pubbug.org/studio"))
                BeginInvoke(new Action(CheckAccount));
        };
        service.Exited += delegate {
            if(!quitting) BeginInvoke(new Action(delegate {
                studio.Enabled=signIn.Enabled=false;
                status.Text="PubBug could not keep its local connection open. Quit other companions using port 3976, then restart PubBug.";
                Reveal();
            }));
        };
        try { service.Start(); service.BeginOutputReadLine(); }
        catch { status.Text="Could not start the companion. Please reinstall PubBug."; }
    }
    void CheckAccount() {
        studio.Enabled=true;
        status.Text="Checking your Codex sign-in…";
        ThreadPool.QueueUserWorkItem(delegate {
            bool ok=false;
            try {
                using(var check=Tool("codex","login status")) {
                    check.StartInfo.RedirectStandardError=true;
                    check.StartInfo.RedirectStandardOutput=true;
                    check.Start();
                    if(check.WaitForExit(15000)) ok=check.ExitCode==0 && (check.StandardError.ReadToEnd()+check.StandardOutput.ReadToEnd()).IndexOf("using ChatGPT",StringComparison.OrdinalIgnoreCase)>=0;
                    else check.Kill();
                }
            } catch {}
            if(!quitting) BeginInvoke(new Action(delegate {
                if(!studio.Enabled)return;
                signIn.Enabled=true;
                status.Text=ok?"Codex is signed in. Opening Studio automatically with zero-click pairing.":"Sign in with ChatGPT to use the included Codex, or open Studio directly to use Claude Code, Gemini CLI, Grok Build, OpenCode, or Antigravity.";
                if(ok) OpenStudio();
            }));
        });
    }
    void Login() {
        if(!signIn.Enabled)return;
        signIn.Enabled=false;
        status.Text="Complete sign-in in your browser. Studio will open when you finish.";
        login=Tool("codex","login");
        login.Exited += delegate(object sender,EventArgs e){
            if(!quitting) BeginInvoke(new Action(delegate {
                signIn.Enabled=true;
                if(((Process)sender).ExitCode==0)CheckAccount();
                else {status.Text="Sign-in did not finish. Check your connection and try again.";Reveal();}
            }));
        };
        try { login.Start(); }
        catch { signIn.Enabled=true;status.Text="Unable to launch the included Codex."; }
    }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        if(!quitting && e.CloseReason==CloseReason.UserClosing && studio.Enabled){ e.Cancel=true;Hide();return; }
        quitting=true;
        if(listener!=null)listener.Unregister(null);
        if(wake!=null)wake.Dispose();
        tray.Visible=false;
        tray.Dispose();
        try { if(login!=null && !login.HasExited) login.Kill(); } catch {}
        try {
            if(service!=null && !service.HasExited) {
                service.StandardInput.Close();
                if(!service.WaitForExit(2500))service.Kill();
            }
        } catch {}
        base.OnFormClosing(e);
    }
}
