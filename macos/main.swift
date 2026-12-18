// Stack Review for macOS: windows around the local review server, which the app starts with the user's own node, gh and git.
import AppKit
import WebKit

let port = ProcessInfo.processInfo.environment["STACK_REVIEW_PORT"] ?? "7783"
let base = URL(string: "http://127.0.0.1:\(port)")!
let home = FileManager.default.homeDirectoryForCurrentUser
let tokenFile = home.appendingPathComponent("Library/Application Support/stack-review/token")
let logFile = home.appendingPathComponent("Library/Logs/stack-review.log")
let appVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
  var server: Process?
  var ready = false
  var token = ""
  var windows: [NSWindow] = []
  var titles: [NSKeyValueObservation] = []
  var quitSignal: DispatchSourceSignal?
  var badgeTimer: Timer?
  var snapshotPath: String?

  func applicationDidFinishLaunching(_ notification: Notification) {
    buildMenu()
    // debugging aid: `Stack Review --snapshot out.png` saves the first window once it has loaded
    let args = CommandLine.arguments
    if let i = args.firstIndex(of: "--snapshot"), i + 1 < args.count { snapshotPath = args[i + 1] }
    // the updater stops the app with SIGTERM; quitting normally also stops the server
    signal(SIGTERM, SIG_IGN)
    quitSignal = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
    quitSignal?.setEventHandler { NSApp.terminate(nil) }
    quitSignal?.resume()
    startServer()
  }

  func applicationWillTerminate(_ notification: Notification) {
    server?.terminationHandler = nil
    server?.terminate()
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    if !hasVisibleWindows && ready { openWindow(url("/")) }
    return true
  }

  // MARK: server

  func request(_ path: String, method: String = "GET", timeout: TimeInterval = 30, done: @escaping ([String: Any]?) -> Void) {
    var request = URLRequest(url: URL(string: path, relativeTo: base)!)
    request.httpMethod = method
    request.timeoutInterval = timeout
    request.setValue(token, forHTTPHeaderField: "x-token")
    if method == "POST" {
      request.setValue("application/json", forHTTPHeaderField: "content-type")
      request.httpBody = Data("{}".utf8)
    }
    URLSession.shared.dataTask(with: request) { data, _, _ in
      let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
      DispatchQueue.main.async { done(json) }
    }.resume()
  }

  /** A server this app didn't start (command line, older version, crashed app) is replaced, so updates can always install. */
  func startServer(attempts: Int = 50) {
    request("/health", timeout: 1) { health in
      guard let health, health["app"] as? String == "stack-review" else { return self.launchServer() }
      if let pid = health["pid"] as? Int, attempts == 50 { kill(pid_t(pid), SIGTERM) }
      guard attempts > 0 else { return self.fail("Another program uses port \(port).", "Quit it, or set STACK_REVIEW_PORT, then open Stack Review again.") }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.startServer(attempts: attempts - 1) }
    }
  }

  func launchServer() {
    guard let script = Bundle.main.resourceURL?.appendingPathComponent("app/server/server.mjs").path else { return }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/bin/zsh")
    // a login shell finds node, gh and git where the user's terminal does
    process.arguments = ["-lc", "exec node \"$0\"", script]
    var env = ProcessInfo.processInfo.environment
    env["STACK_REVIEW_APP"] = Bundle.main.bundlePath
    env["STACK_REVIEW_APP_PID"] = String(getpid())
    process.environment = env
    if !FileManager.default.fileExists(atPath: logFile.path) { FileManager.default.createFile(atPath: logFile.path, contents: nil) }
    if let log = try? FileHandle(forWritingTo: logFile) {
      log.seekToEndOfFile()
      process.standardOutput = log
      process.standardError = log
    }
    process.terminationHandler = { p in DispatchQueue.main.async { self.serverStopped(p.terminationStatus) } }
    do {
      try process.run()
    } catch {
      return fail("Stack Review could not start its review server.", error.localizedDescription)
    }
    server = process
    waitForServer(attempts: 150)
  }

  func waitForServer(attempts: Int) {
    request("/health", timeout: 1) { health in
      if health?["version"] as? String == appVersion { return self.serverReady() }
      guard attempts > 0, self.server?.isRunning == true else { return }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.waitForServer(attempts: attempts - 1) }
    }
  }

  func serverStopped(_ status: Int32) {
    server = nil
    if status == 127 {
      return fail("Stack Review needs Node.js", "Install it, then open Stack Review again:\n\nbrew install node")
    }
    let message = ready ? "The review server stopped." : "The review server did not start."
    let alert = NSAlert()
    alert.messageText = message
    alert.informativeText = "Details are in ~/Library/Logs/stack-review.log"
    alert.addButton(withTitle: "Restart Server")
    alert.addButton(withTitle: "Quit")
    if alert.runModal() == .alertFirstButtonReturn { launchServer() } else { NSApp.terminate(nil) }
  }

  func fail(_ message: String, _ details: String) {
    let alert = NSAlert()
    alert.messageText = message
    alert.informativeText = details
    alert.addButton(withTitle: "Quit")
    alert.runModal()
    NSApp.terminate(nil)
  }

  func serverReady() {
    token = (try? String(contentsOf: tokenFile, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    if ready {
      // the server restarted: pages reconnect by themselves
      return
    }
    ready = true
    // STACK_REVIEW_OPEN=/review?repo=o/r&pr=1 starts on that page (debugging)
    openWindow(url(ProcessInfo.processInfo.environment["STACK_REVIEW_OPEN"] ?? "/"))
    NSApp.activate(ignoringOtherApps: true)
    refreshBadge()
    badgeTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { _ in self.refreshBadge() }
  }

  /** Dock badge: PRs in the first inbox section (by default the ones waiting for your review) plus unread activity. */
  func refreshBadge() {
    request("/api/inbox", timeout: 40) { inbox in
      guard let inbox else { return }
      let waiting = (inbox["sections"] as? [[String: Any]])?.first?["count"] as? Int ?? 0
      let activity = (inbox["activity"] as? [Any])?.count ?? 0
      NSApp.dockTile.badgeLabel = waiting + activity > 0 ? String(waiting + activity) : nil
    }
  }

  // MARK: windows

  func url(_ path: String) -> URL {
    var parts = URLComponents(url: URL(string: path, relativeTo: base)!, resolvingAgainstBaseURL: true)!
    parts.queryItems = (parts.queryItems ?? []).filter { $0.name != "t" } + [URLQueryItem(name: "t", value: token)]
    return parts.url!
  }

  @discardableResult
  func openWindow(_ target: URL?, configuration: WKWebViewConfiguration = WKWebViewConfiguration()) -> WKWebView {
    if target != nil {
      // page errors go to the app's log, since there is no console to look at
      let hook = "addEventListener('error', e => webkit.messageHandlers.log.postMessage(`${e.message} at ${e.filename}:${e.lineno}`));" +
        "addEventListener('unhandledrejection', e => webkit.messageHandlers.log.postMessage(`unhandled: ${e.reason?.stack ?? e.reason}`))"
      configuration.userContentController.addUserScript(WKUserScript(source: hook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
      configuration.userContentController.add(self, name: "log")
    }
    let webView = WKWebView(frame: .zero, configuration: configuration)
    if #available(macOS 13.3, *) { webView.isInspectable = true }
    webView.navigationDelegate = self
    webView.uiDelegate = self
    webView.allowsBackForwardNavigationGestures = true
    webView.allowsMagnification = true
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1440, height: 920),
      styleMask: [.titled, .closable, .miniaturizable, .resizable],
      backing: .buffered,
      defer: false
    )
    window.isReleasedWhenClosed = false
    window.contentView = webView
    window.title = "Stack Review"
    window.delegate = self
    window.tabbingIdentifier = "stack-review"
    if let last = windows.last {
      window.setFrame(last.frame, display: false)
      window.setFrameTopLeftPoint(window.cascadeTopLeft(from: NSPoint(x: last.frame.minX, y: last.frame.maxY)))
    } else {
      window.setFrameAutosaveName("main")
      if !window.setFrameUsingName("main") { window.center() }
    }
    windows.append(window)
    titles.append(webView.observe(\.title) { view, _ in window.title = view.title.flatMap { $0.isEmpty ? nil : $0 } ?? "Stack Review" })
    if let target { webView.load(URLRequest(url: target)) }
    window.makeKeyAndOrderFront(nil)
    return webView
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    FileHandle.standardError.write(Data("page error: \(message.body)\n".utf8))
  }

  func windowWillClose(_ notification: Notification) {
    windows.removeAll { $0 === notification.object as? NSWindow }
  }

  var currentWebView: WKWebView? { NSApp.keyWindow?.contentView as? WKWebView }

  func isOurs(_ url: URL) -> Bool { url.host == "127.0.0.1" && url.port == base.port }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let target = action.request.url else { return decisionHandler(.cancel) }
    if action.targetFrame?.isMainFrame == false || ["about", "data", "blob"].contains(target.scheme ?? "") { return decisionHandler(.allow) }
    if !isOurs(target) {
      // GitHub, CI logs and other links open in the default browser
      if ["http", "https", "mailto"].contains(target.scheme ?? "") { NSWorkspace.shared.open(target) }
      return decisionHandler(.cancel)
    }
    if action.navigationType == .linkActivated && action.modifierFlags.contains(.command) {
      openWindow(target)
      return decisionHandler(.cancel)
    }
    decisionHandler(.allow)
  }

  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    guard let target = action.request.url else { return nil }
    if isOurs(target) { return openWindow(nil, configuration: configuration) }
    NSWorkspace.shared.open(target)
    return nil
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard let path = snapshotPath else { return }
    snapshotPath = nil
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
      webView.evaluateJavaScript(ProcessInfo.processInfo.environment["STACK_REVIEW_DEBUG_JS"] ?? "document.body.innerText.slice(0, 300)") { text, error in
        FileHandle.standardError.write(Data("page text: \(text ?? error ?? "")\n".utf8))
      }
      // STACK_REVIEW_SNAPSHOT_DELAY=<seconds> waits for UI the debug script opens asynchronously
      let delay = Double(ProcessInfo.processInfo.environment["STACK_REVIEW_SNAPSHOT_DELAY"] ?? "") ?? 0
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
        webView.takeSnapshot(with: nil) { image, _ in
          guard let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else { return }
          try? png.write(to: URL(fileURLWithPath: path))
        }
      }
    }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

  // MARK: JavaScript dialogs (confirm() guards deleting and merging)

  func sheet(_ alert: NSAlert, for webView: WKWebView, done: @escaping (NSApplication.ModalResponse) -> Void) {
    if let window = webView.window { alert.beginSheetModal(for: window, completionHandler: done) } else { done(alert.runModal()) }
  }

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let alert = NSAlert()
    alert.messageText = message
    alert.addButton(withTitle: "OK")
    sheet(alert, for: webView) { _ in completionHandler() }
  }

  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let alert = NSAlert()
    alert.messageText = message
    alert.addButton(withTitle: "OK")
    alert.addButton(withTitle: "Cancel")
    sheet(alert, for: webView) { completionHandler($0 == .alertFirstButtonReturn) }
  }

  // WKWebView shows no file picker of its own: "click to add files" in a comment box opens this
  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = false
    let done: (NSApplication.ModalResponse) -> Void = { completionHandler($0 == .OK ? panel.urls : nil) }
    if let window = webView.window { panel.beginSheetModal(for: window, completionHandler: done) } else { done(panel.runModal()) }
  }

  // MARK: menu

  @objc func newWindow(_ sender: Any?) { if ready { openWindow(url("/")) } }
  @objc func goInbox(_ sender: Any?) {
    if let view = currentWebView { view.load(URLRequest(url: url("/"))) } else { newWindow(sender) }
  }
  @objc func zoomIn(_ sender: Any?) { currentWebView.map { $0.pageZoom = min($0.pageZoom + 0.1, 3) } }
  @objc func zoomOut(_ sender: Any?) { currentWebView.map { $0.pageZoom = max($0.pageZoom - 0.1, 0.5) } }
  @objc func zoomReset(_ sender: Any?) { currentWebView?.pageZoom = 1 }

  @objc func checkForUpdates(_ sender: Any?) {
    request("/api/update?force=1") { status in
      let alert = NSAlert()
      guard let status, status["error"] == nil else {
        alert.messageText = "Couldn't check for updates"
        alert.informativeText = status?["error"] as? String ?? "The review server did not answer."
        alert.runModal()
        return
      }
      guard status["available"] as? Bool == true, let latest = status["latest"] as? String else {
        alert.messageText = "You're up to date"
        alert.informativeText = "Stack Review \(appVersion) is the latest version."
        alert.runModal()
        return
      }
      alert.messageText = "Stack Review \(latest) is available"
      alert.informativeText = "You have \(appVersion). The app restarts to install it; pending comments stay saved.\n\n" + String((status["notes"] as? String ?? "").prefix(800))
      alert.addButton(withTitle: "Install and Restart")
      alert.addButton(withTitle: "Later")
      guard alert.runModal() == .alertFirstButtonReturn else { return }
      self.request("/api/update", method: "POST", timeout: 300) { result in
        guard result?["ok"] as? Bool != true else { return }
        let failed = NSAlert()
        failed.messageText = "The update failed"
        failed.informativeText = result?["message"] as? String ?? "The review server did not answer."
        failed.runModal()
      }
    }
  }

  func buildMenu() {
    func item(_ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, mine: Bool = false) -> NSMenuItem {
      let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
      item.keyEquivalentModifierMask = mods
      if mine { item.target = self }
      return item
    }
    let app = NSMenu()
    app.addItem(item("About Stack Review", #selector(NSApplication.orderFrontStandardAboutPanel(_:))))
    app.addItem(item("Check for Updates…", #selector(checkForUpdates(_:)), mine: true))
    app.addItem(.separator())
    app.addItem(item("Hide Stack Review", #selector(NSApplication.hide(_:)), "h"))
    app.addItem(item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]))
    app.addItem(item("Show All", #selector(NSApplication.unhideAllApplications(_:))))
    app.addItem(.separator())
    app.addItem(item("Quit Stack Review", #selector(NSApplication.terminate(_:)), "q"))

    let file = NSMenu(title: "File")
    file.addItem(item("New Window", #selector(newWindow(_:)), "n", mine: true))
    file.addItem(item("Inbox", #selector(goInbox(_:)), "i", [.command, .shift], mine: true))
    file.addItem(.separator())
    file.addItem(item("Close Window", #selector(NSWindow.performClose(_:)), "w"))

    let edit = NSMenu(title: "Edit")
    edit.addItem(item("Undo", Selector(("undo:")), "z"))
    edit.addItem(item("Redo", Selector(("redo:")), "z", [.command, .shift]))
    edit.addItem(.separator())
    edit.addItem(item("Cut", #selector(NSText.cut(_:)), "x"))
    edit.addItem(item("Copy", #selector(NSText.copy(_:)), "c"))
    edit.addItem(item("Paste", #selector(NSText.paste(_:)), "v"))
    edit.addItem(item("Select All", #selector(NSText.selectAll(_:)), "a"))

    let view = NSMenu(title: "View")
    view.addItem(item("Reload", #selector(WKWebView.reload(_:)), "r"))
    view.addItem(item("Back", #selector(WKWebView.goBack(_:)), "["))
    view.addItem(item("Forward", #selector(WKWebView.goForward(_:)), "]"))
    view.addItem(.separator())
    view.addItem(item("Actual Size", #selector(zoomReset(_:)), "0", mine: true))
    view.addItem(item("Zoom In", #selector(zoomIn(_:)), "+", mine: true))
    view.addItem(item("Zoom Out", #selector(zoomOut(_:)), "-", mine: true))
    view.addItem(.separator())
    view.addItem(item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]))

    let window = NSMenu(title: "Window")
    window.addItem(item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"))
    window.addItem(item("Zoom", #selector(NSWindow.performZoom(_:))))
    NSApp.windowsMenu = window

    let main = NSMenu()
    for (title, menu) in [("Stack Review", app), ("File", file), ("Edit", edit), ("View", view), ("Window", window)] {
      let top = NSMenuItem(title: title, action: nil, keyEquivalent: "")
      top.submenu = menu
      main.addItem(top)
    }
    NSApp.mainMenu = main
  }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
