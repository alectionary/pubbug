import AppKit

let root = Bundle.main.bundleURL.appendingPathComponent("Contents/MacOS")
let resources = Bundle.main.resourceURL!
let home = FileManager.default.homeDirectoryForCurrentUser.path
let studio = URL(string: "https://pubbug.org/studio")!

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

final class Companion: NSObject, NSApplicationDelegate {
    var item: NSStatusItem!
    var server: Process?
    var serverStdin: Pipe?
    var login: Process?
    var ready = false
    var quitting = false
    let status = NSMenuItem(title: "Starting…", action: nil, keyEquivalent: "")
    let pairingItem = NSMenuItem(title: "Pairing code: —", action: #selector(copyPairingCode), keyEquivalent: "c")
    let signIn = NSMenuItem(title: "Sign in to Codex…", action: #selector(startLogin), keyEquivalent: "")
    var pairingCode = ""

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "ladybug.fill", accessibilityDescription: "PubBug")
        item.button?.toolTip = "PubBug Companion"
        let menu = NSMenu()
        menu.addItem(status)
        pairingItem.target = self
        pairingItem.isEnabled = false
        menu.addItem(pairingItem)
        menu.addItem(.separator())
        let open = menu.addItem(withTitle: "Open Agent Studio", action: #selector(openStudio), keyEquivalent: "o")
        open.target = self
        signIn.target = self
        menu.addItem(signIn)
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit PubBug Companion", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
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
                self.status.title = "Companion stopped"
                let alert = NSAlert()
                alert.messageText = "Could not keep PubBug running"
                alert.informativeText = "If you already started the companion in Terminal, stop it with Control-C before opening this app. Only one companion can use port 3976."
                alert.runModal()
                NSApp.terminate(nil)
            }
        }
        do { try child.run() } catch { failure("Unable to start the local companion. Download a fresh copy of the app.") }
    }

    func started() {
        ready = true
        status.title = "PubBug is running"
        let check = tool("codex", ["login", "status"])
        let output = Pipe()
        check.standardOutput = output
        check.standardError = output
        check.terminationHandler = { proc in
            let message = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            DispatchQueue.main.async {
                if proc.terminationStatus == 0 && message.localizedCaseInsensitiveContains("using ChatGPT") {
                    self.status.title = "Codex signed in"
                    self.openStudio()
                } else {
                    NSApp.activate(ignoringOtherApps: true)
                    let alert = NSAlert()
                    alert.messageText = "Connect a research agent"
                    alert.informativeText = "Sign in with ChatGPT in your browser to use the included Codex. If you already use Claude Code or Antigravity CLI, you can open Studio directly. Keep the ladybug in your menu bar while auditing."
                    alert.addButton(withTitle: "Sign in with ChatGPT")
                    alert.addButton(withTitle: "Open Studio")
                    if alert.runModal() == .alertFirstButtonReturn { self.startLogin() }
                    else { self.openStudio() }
                }
            }
        }
        do { try check.run() } catch { failure("Could not check the included Codex. You can still use Claude Code or Antigravity CLI.") }
    }

    func failure(_ text: String) {
        let alert = NSAlert()
        alert.messageText = "PubBug Companion"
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
                    self.openStudio()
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

    @objc func openStudio() {
        guard ready else { return }
        if pairingCode.count == 6,
           let autoUrl = URL(string: "https://pubbug.org/studio#pair=\(pairingCode)") {
            NSWorkspace.shared.open(autoUrl)
            return
        }
        NSWorkspace.shared.open(studio)
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openStudio()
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
