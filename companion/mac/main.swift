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
    var env = ProcessInfo.processInfo.environment.filter { ["HOME", "USER", "TMPDIR", "LANG"].contains($0.key) }
    env["PATH"] = [root.path, home + "/.local/bin", home + "/.npm-global/bin", home + "/.volta/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].joined(separator: ":")
    proc.environment = env
    proc.standardInput = FileHandle.nullDevice
    proc.standardOutput = FileHandle.nullDevice
    proc.standardError = FileHandle.nullDevice
    return proc
}

final class Companion: NSObject, NSApplicationDelegate {
    var item: NSStatusItem!
    var server: Process?
    var login: Process?
    var ready = false
    var quitting = false
    let status = NSMenuItem(title: "Starting…", action: nil, keyEquivalent: "")
    let signIn = NSMenuItem(title: "Sign in to Codex…", action: #selector(startLogin), keyEquivalent: "")

    func applicationDidFinishLaunching(_ notification: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = NSImage(systemSymbolName: "ladybug.fill", accessibilityDescription: "PubBug")
        item.button?.toolTip = "PubBug Companion"
        let menu = NSMenu()
        menu.addItem(status)
        menu.addItem(.separator())
        let open = menu.addItem(withTitle: "Open Agent Studio", action: #selector(openStudio), keyEquivalent: "o")
        open.target = self
        signIn.target = self
        menu.addItem(signIn)
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit PubBug Companion", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = menu
        let child = tool("node", ["--jitless", resources.appendingPathComponent("studio.mjs").path])
        server = child
        let pipe = Pipe()
        child.standardOutput = pipe
        pipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            handle.readabilityHandler = nil
            if !data.isEmpty { DispatchQueue.main.async { self.started() } }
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

    @objc func openStudio() {
        if ready { NSWorkspace.shared.open(studio) }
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
