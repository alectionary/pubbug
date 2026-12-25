import AppKit
import WebKit

let root = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS")
let resources = Bundle.main.resourceURL!
let home = FileManager.default.homeDirectoryForCurrentUser.path
let studioBase = URL(string: "https://pubbug.org/studio")!

func tool(_ name: String, _ arguments: [String]) -> Process {
    let proc = Process()
    proc.executableURL = root.appendingPathComponent(name)
    proc.arguments = arguments
    proc.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
    var env = ProcessInfo.processInfo.environment
    env.removeValue(forKey: "NODE_OPTIONS")
    env.removeValue(forKey: "NODE_PATH")
    let extraPaths = [
        root.path,
        home + "/.local/bin",
        home + "/.grok/bin",
        home + "/.npm-global/bin",
        home + "/.opencode/bin",
        home + "/.claude/local",
        home + "/.volta/bin",
        home + "/.bun/bin",
        home + "/.asdf/shims",
        home + "/.mise/shims",
        home + "/.local/share/mise/shims",
        home + "/.fnm/current/bin",
        home + "/Library/pnpm",
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
    ]
    let existing = (env["PATH"] ?? "").split(separator: ":").map(String.init)
    var merged: [String] = []
    for p in extraPaths + existing {
        if !p.isEmpty && !merged.contains(p) { merged.append(p) }
    }
    env["PATH"] = merged.joined(separator: ":")
    proc.environment = env
    proc.standardInput = FileHandle.nullDevice
    proc.standardOutput = FileHandle.nullDevice
    proc.standardError = FileHandle.nullDevice
    return proc
}

final class Companion: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    var item: NSStatusItem!
    var window: NSWindow?
    var webView: WKWebView?
    var server: Process?
    var serverStdin: Pipe?
    var login: Process?
    var ready = false
    var quitting = false
    var pairingCode = ""
    var activeDownloads: [WKDownload: URL] = [:]

    let status = NSMenuItem(title: "Starting…", action: nil, keyEquivalent: "")
    let pairingItem = NSMenuItem(title: "Pairing code: —", action: #selector(copyPairingCode), keyEquivalent: "c")
    let signIn = NSMenuItem(title: "Sign in to Codex…", action: #selector(startLogin), keyEquivalent: "")

    func buildMainMenu() {
        let mainMenu = NSMenu()

        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Show PubBug Window", action: #selector(openDesktopWindow), keyEquivalent: "n")
        appMenu.addItem(withTitle: "Open in Default Browser", action: #selector(openInBrowser), keyEquivalent: "o")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Hide PubBug", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "Quit PubBug", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        let viewItem = NSMenuItem()
        let viewMenu = NSMenu(title: "View")
        viewMenu.addItem(withTitle: "Reload", action: #selector(reloadWindow), keyEquivalent: "r")
        viewMenu.addItem(withTitle: "Go Back", action: #selector(goBack), keyEquivalent: "[")
        viewMenu.addItem(withTitle: "Go Forward", action: #selector(goForward), keyEquivalent: "]")
        viewItem.submenu = viewMenu
        mainMenu.addItem(viewItem)

        let windowItem = NSMenuItem()
        let windowMenu = NSMenu(title: "Window")
        windowMenu.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowItem.submenu = windowMenu
        mainMenu.addItem(windowItem)

        NSApp.mainMenu = mainMenu
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        buildMainMenu()

        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "ladybug.fill", accessibilityDescription: "PubBug")
        item.button?.toolTip = "PubBug"
        let menu = NSMenu()
        menu.addItem(status)
        pairingItem.target = self
        pairingItem.isEnabled = false
        menu.addItem(pairingItem)
        menu.addItem(.separator())
        let openWin = menu.addItem(withTitle: "Open PubBug Window", action: #selector(openDesktopWindow), keyEquivalent: "n")
        openWin.target = self
        let openBrowser = menu.addItem(withTitle: "Open in Default Browser", action: #selector(openInBrowser), keyEquivalent: "o")
        openBrowser.target = self
        signIn.target = self
        menu.addItem(signIn)
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit PubBug", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = menu

        let child = tool("node", ["--jitless", resources.appendingPathComponent("studio.mjs").path, "--desktop"])
        let stdinPipe = Pipe()
        serverStdin = stdinPipe
        child.standardInput = stdinPipe
        server = child
        let pipe = Pipe()
        child.standardOutput = pipe
        pipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            if data.isEmpty {
                handle.readabilityHandler = nil
                return
            }
            let text = String(decoding: data, as: UTF8.self)
            DispatchQueue.main.async {
                for marker in ["Pairing code rotated: ", "Pairing code: "] {
                    if let range = text.range(of: marker, options: .backwards) {
                        let tail = text[range.upperBound...]
                        let code = String(tail.prefix(6)).filter { $0.isNumber }
                        if code.count == 6 {
                            self.pairingCode = code
                            self.pairingItem.title = "Copy pairing code: \(code)"
                            self.pairingItem.isEnabled = true
                            break
                        }
                    }
                }
                if !self.ready { self.started() }
            }
        }
        child.terminationHandler = { _ in
            DispatchQueue.main.async {
                if self.quitting { return }
                self.handleCompanionExit()
            }
        }
        do { try child.run() } catch { failure("Unable to start the local companion. Download a fresh copy of the app.") }
    }

    func handleCompanionExit() {
        guard let url = URL(string: "http://127.0.0.1:3976/health") else {
            showCompanionStoppedAlert()
            return
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 2.0
        URLSession.shared.dataTask(with: request) { data, response, _ in
            let httpOk = (response as? HTTPURLResponse)?.statusCode == 200
            let jsonOk: Bool = {
                guard let data,
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let ok = obj["ok"] as? Bool,
                      let site = obj["site"] as? String,
                      let pairingEnabled = obj["pairingEnabled"] as? Bool else {
                    return false
                }
                return ok && site == "https://pubbug.org" && pairingEnabled
            }()
            DispatchQueue.main.async {
                if self.quitting { return }
                if httpOk && jsonOk {
                    self.ready = true
                    self.status.title = "Connected to existing companion"
                    self.ensureDesktopWindow(navigateIfNeeded: true)
                    return
                }
                self.showCompanionStoppedAlert()
            }
        }.resume()
    }

    func showCompanionStoppedAlert() {
        status.title = "Companion stopped"
        let alert = NSAlert()
        alert.messageText = "Could not keep PubBug running"
        alert.informativeText = "If you already started the companion in Terminal, stop it with Control-C before opening this app. Only one companion can use port 3976."
        alert.runModal()
        NSApp.terminate(nil)
    }

    func pairedStudioURL() -> URL {
        if pairingCode.count == 6,
           let url = URL(string: "https://pubbug.org/studio#pair=\(pairingCode)") {
            return url
        }
        return studioBase
    }

    func ensureDesktopWindow(navigateIfNeeded: Bool) {
        if let existing = window {
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            if navigateIfNeeded, let wv = webView, wv.url == nil {
                wv.load(URLRequest(url: pairedStudioURL()))
            }
            return
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: 1360, height: 880), configuration: config)
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.allowsBackForwardNavigationGestures = true
        wv.customUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15 PubBugDesktop/1.2"

        let win = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1360, height: 880),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        win.title = "PubBug"
        win.minSize = NSSize(width: 820, height: 560)
        win.center()
        win.isReleasedWhenClosed = false
        win.delegate = self
        win.contentView = wv
        window = win
        webView = wv
        wv.load(URLRequest(url: pairedStudioURL()))
        win.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func started() {
        ready = true
        status.title = "PubBug is running"
        ensureDesktopWindow(navigateIfNeeded: true)
        let check = tool("codex", ["login", "status"])
        let output = Pipe()
        check.standardOutput = output
        check.standardError = output
        check.terminationHandler = { proc in
            let message = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            DispatchQueue.main.async {
                if proc.terminationStatus == 0 && message.localizedCaseInsensitiveContains("using ChatGPT") {
                    self.status.title = "Codex signed in"
                } else {
                    self.status.title = "PubBug ready · sign in via menu"
                }
            }
        }
        try? check.run()
    }

    func failure(_ text: String) {
        let alert = NSAlert()
        alert.messageText = "PubBug"
        alert.informativeText = text
        alert.runModal()
    }

    @objc func startLogin() {
        guard login == nil else { return }
        let proc = tool("codex", ["login"])
        login = proc
        status.title = "Waiting for browser sign-in…"
        proc.terminationHandler = { result in
            DispatchQueue.main.async {
                self.login = nil
                if self.quitting { return }
                if result.terminationStatus == 0 {
                    self.status.title = "Codex signed in"
                    self.ensureDesktopWindow(navigateIfNeeded: false)
                    self.webView?.load(URLRequest(url: self.pairedStudioURL()))
                } else {
                    self.status.title = "Sign-in incomplete"
                    self.failure("Sign-in did not finish. Choose Sign in to Codex from the ladybug menu to try again.")
                }
            }
        }
        do { try proc.run() } catch { login = nil; failure("Unable to start Codex sign-in.") }
    }

    @objc func copyPairingCode() {
        guard !pairingCode.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(pairingCode, forType: .string)
    }

    @objc func openDesktopWindow() {
        guard ready else { return }
        ensureDesktopWindow(navigateIfNeeded: true)
    }

    @objc func openInBrowser() {
        guard ready else { return }
        NSWorkspace.shared.open(pairedStudioURL())
    }

    @objc func reloadWindow() {
        webView?.reload()
    }

    @objc func goBack() {
        if webView?.canGoBack == true { webView?.goBack() }
    }

    @objc func goForward() {
        if webView?.canGoForward == true { webView?.goForward() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        let host = url.host?.lowercased() ?? ""
        if url.scheme == "blob" || url.scheme == "data" || host == "pubbug.org" || host == "www.pubbug.org" || host == "127.0.0.1" || host == "localhost" {
            if navigationAction.shouldPerformDownload {
                decisionHandler(.download)
            } else {
                decisionHandler(.allow)
            }
            return
        }
        if navigationAction.navigationType == .linkActivated {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.canShowMIMEType {
            decisionHandler(.allow)
        } else {
            decisionHandler(.download)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let downloads = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first ?? FileManager.default.homeDirectoryForCurrentUser
        let safeName = suggestedFilename.isEmpty ? "pubbug-export.md" : suggestedFilename
        var dest = downloads.appendingPathComponent(safeName)
        var counter = 1
        while FileManager.default.fileExists(atPath: dest.path) {
            let stem = (safeName as NSString).deletingPathExtension
            let ext = (safeName as NSString).pathExtension
            let nextName = ext.isEmpty ? "\(stem)-\(counter)" : "\(stem)-\(counter).\(ext)"
            dest = downloads.appendingPathComponent(nextName)
            counter += 1
        }
        activeDownloads[download] = dest
        completionHandler(dest)
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let dest = activeDownloads.removeValue(forKey: download) {
            NSWorkspace.shared.activateFileViewerSelecting([dest])
        }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.begin { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            let host = url.host?.lowercased() ?? ""
            if host == "pubbug.org" || host == "www.pubbug.org" {
                webView.load(navigationAction.request)
            } else {
                NSWorkspace.shared.open(url)
            }
        }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "PubBug"
        alert.informativeText = message
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openDesktopWindow()
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        quitting = true
        if let server, server.isRunning { server.terminate() }
        if let login, login.isRunning { login.terminate() }
    }
}

let app = NSApplication.shared
let delegate = Companion()
app.delegate = delegate
app.run()
