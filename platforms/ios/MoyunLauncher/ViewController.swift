import UIKit
import WebKit
import CryptoKit

/// 云昭·曦月 · iOS 版（WKWebView 壳）
/// 与桌面端共用同一套水墨界面资源（WebAssets 文件夹引用）。
/// iOS 不允许 JIT 编译与第三方 JVM 分发，本应用提供版本清单、账户、偏好与中文设置引导。
final class ViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var webView: WKWebView!
    private let paperColor = UIColor(red: 0xF3 / 255.0, green: 0xEE / 255.0, blue: 0xE2 / 255.0, alpha: 1.0)
    private let inkColor = UIColor(red: 0x1C / 255.0, green: 0x1B / 255.0, blue: 0x18 / 255.0, alpha: 1.0)
    private let toastLabel = PaddedLabel()

    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = paperColor

        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(self, name: "inkNative")
        configuration.setURLSchemeHandler(XiyueSchemeHandler(store: XiyueStore.shared), forURLScheme: "xiyue")
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false

        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = paperColor
        web.scrollView.backgroundColor = paperColor
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        web.accessibilityIdentifier = "moyun-webview"
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])
        self.webView = web
        XiyueStore.shared.attach(web: web)

        configureToast()
        loadWebApp()
    }

    private func configureToast() {
        toastLabel.translatesAutoresizingMaskIntoConstraints = false
        toastLabel.backgroundColor = inkColor.withAlphaComponent(0.92)
        toastLabel.textColor = paperColor
        toastLabel.font = UIFont.systemFont(ofSize: 14, weight: .medium)
        toastLabel.textAlignment = .center
        toastLabel.numberOfLines = 0
        toastLabel.layer.cornerRadius = 14
        toastLabel.layer.masksToBounds = true
        toastLabel.isHidden = true
        toastLabel.alpha = 0
        view.addSubview(toastLabel)
        NSLayoutConstraint.activate([
            toastLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            toastLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -86),
            toastLabel.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -48)
        ])
    }

    private func loadWebApp() {
        guard let root = Bundle.main.url(forResource: "WebAssets", withExtension: nil) else {
            showFatal("未找到 WebAssets 资源目录。请用 Xcode 重新编译安装云昭·曦月。")
            return
        }
        let index = root.appendingPathComponent("index.html")
        guard FileManager.default.fileExists(atPath: index.path) else {
            showFatal("未找到 index.html，应用资源不完整，请重新编译安装。")
            return
        }
        webView.loadFileURL(index, allowingReadAccessTo: root)
    }

    private func showFatal(_ message: String) {
        let label = UILabel()
        label.translatesAutoresizingMaskIntoConstraints = false
        label.text = message
        label.textColor = inkColor
        label.font = UIFont.systemFont(ofSize: 15)
        label.numberOfLines = 0
        label.textAlignment = .center
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 28),
            label.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -28)
        ])
    }

    // MARK: - WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "inkNative",
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }
        let payload = body["payload"]
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            switch action {
            case "toast":
                self.showToast(payload as? String ?? "")
            case "vibrate":
                let ms = (payload as? NSNumber)?.intValue ?? 12
                if ms > 0 {
                    let generator = UIImpactFeedbackGenerator(style: .light)
                    generator.prepare()
                    generator.impactOccurred()
                }
            case "openExternal":
                if let text = payload as? String { self.openExternal(text) }
            case "share":
                if let text = payload as? String { self.shareText(text) }
            case "copyText":
                UIPasteboard.general.string = payload as? String ?? ""
                self.showToast("已复制")
            default:
                if action.hasPrefix("xiyue:") {
                    self.handleXiyue(action: String(action.dropFirst(6)), payload: payload as? [String: Any] ?? [:])
                }
            }
        }
    }

    // MARK: - 曦月殿（延迟下载的内容包）

    private func handleXiyue(action: String, payload: [String: Any]) {
        let store = XiyueStore.shared
        let replyId = payload["id"] as? String
        let reply: ([String: Any]) -> Void = { [weak self] obj in
            guard let replyId = replyId,
                  JSONSerialization.isValidJSONObject(obj),
                  let data = try? JSONSerialization.data(withJSONObject: obj),
                  let json = String(data: data, encoding: .utf8),
                  let idJS = ViewController.jsString(replyId),
                  let jsonJS = ViewController.jsString(json) else { return }
            let js = "window.inkXiyueReply && window.inkXiyueReply(\(idJS), \(jsonJS))"
            DispatchQueue.main.async { self?.webView.evaluateJavaScript(js, completionHandler: nil) }
        }
        switch action {
        case "status":
            reply(store.status())
        case "install":
            let jobId = payload["jobId"] as? String ?? "xy-\(Int(Date().timeIntervalSince1970))"
            let url = payload["url"] as? String ?? ""
            reply(store.startInstall(jobId: jobId, overrideUrl: url))
        case "cancel":
            reply(store.cancel(jobId: payload["jobId"] as? String ?? ""))
        case "verify":
            reply(store.verify())
        case "remove":
            reply(store.remove(keepCache: (payload["keepCache"] as? Bool) ?? true))
        case "clearCache":
            reply(store.clearCache())
        case "openDir":
            reply(store.openDir())
        case "setUrl":
            reply(store.setUrl(payload["url"] as? String ?? ""))
        case "sheetFetch":
            let urlStr = (payload["url"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let binary = (payload["binary"] as? Bool) ?? false
            guard let u = URL(string: urlStr), let scheme = u.scheme?.lowercased(), (scheme == "https" || scheme == "http"), let host = u.host?.lowercased(), ViewController.isSheetHost(host) else {
                reply(["error": "不支持的曲谱来源"])
                return
            }
            var req = URLRequest(url: u)
            req.timeoutInterval = 16
            req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", forHTTPHeaderField: "User-Agent")
            req.setValue("zh-CN,zh;q=0.9,en;q=0.6", forHTTPHeaderField: "Accept-Language")
            URLSession.shared.dataTask(with: req) { data, resp, err in
                if let err = err {
                    reply(["error": err.localizedDescription])
                    return
                }
                guard let d = data, !d.isEmpty else {
                    reply(["error": "曲谱网站返回为空"])
                    return
                }
                if d.count > 6 * 1024 * 1024 {
                    reply(["error": "曲谱内容过大"])
                    return
                }
                let mime = resp?.mimeType ?? (binary ? "image/jpeg" : "text/html")
                var out: [String: Any] = ["ok": true, "contentType": mime]
                if binary {
                    out["base64"] = d.base64EncodedString()
                } else {
                    out["text"] = String(data: d, encoding: .utf8) ?? ""
                }
                reply(out)
            }.resume()
        default:
            reply(["error": "未知操作"])
        }
    }

    static func isSheetHost(_ host: String) -> Bool {
        let h = host.lowercased()
        if h == "163.com" || h.hasSuffix(".163.com") || h == "126.net" || h.hasSuffix(".126.net") {
            return true
        }
        let suffixes = ["jianpu.space", "bing.com", "bitmidi.com", "jianpu.cn", "jianpujia.com", "cangqiang.com.cn", "milianshe.cn", "lupipi.com", "soujianpu.com", "cnjpw.net", "xinyuepu.com", "qupu.wang", "jianpuw.com", "gepuwang.net", "gangqinpu.com", "tan8.com", "91qupu.com"]
        for d in suffixes {
            if h == d || h.hasSuffix("." + d) { return true }
        }
        return false
    }

    static func jsString(_ value: String) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    // MARK: - Actions

    private func showToast(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        toastLabel.text = trimmed
        toastLabel.isHidden = false
        toastLabel.alpha = 0
        UIView.animate(withDuration: 0.2) { self.toastLabel.alpha = 1 }
        NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(hideToast), object: nil)
        perform(#selector(hideToast), with: nil, afterDelay: 2.4)
    }

    @objc private func hideToast() {
        UIView.animate(withDuration: 0.25, animations: {
            self.toastLabel.alpha = 0
        }, completion: { _ in
            self.toastLabel.isHidden = true
        })
    }

    private func openExternal(_ text: String) {
        guard let url = URL(string: text),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" || scheme == "mailto" else { return }
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
    }

    private func shareText(_ text: String) {
        let controller = UIActivityViewController(activityItems: [text], applicationActivities: nil)
        if let popover = controller.popoverPresentationController {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        present(controller, animated: true, completion: nil)
    }

    // MARK: - WKNavigationDelegate

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           (scheme == "http" || scheme == "https"),
           navigationAction.navigationType == .linkActivated {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }
}

/// 带内边距的提示标签
final class PaddedLabel: UILabel {
    var insets = UIEdgeInsets(top: 10, left: 16, bottom: 10, right: 16)

    override func drawText(in rect: CGRect) {
        super.drawText(in: rect.inset(by: insets))
    }

    override var intrinsicContentSize: CGSize {
        let base = super.intrinsicContentSize
        return CGSize(width: base.width + insets.left + insets.right,
                      height: base.height + insets.top + insets.bottom)
    }
}


// MARK: - 曦月殿：本地内容包存储 / 下载 / 校验 / 解压 / 资源协议

enum XiyueError: Error {
    case message(String)
    case cancelled
    static func describe(_ e: Error) -> String {
        switch e {
        case XiyueError.message(let m): return m
        case XiyueError.cancelled: return "已取消安装"
        default: return e.localizedDescription
        }
    }
}

final class XiyueStore: NSObject, URLSessionDownloadDelegate {
    static let shared = XiyueStore()
    let version = "1.0.0"
    let zipName = "xiyuedian-pack-1.0.0.zip"
    let zipBytes: Int64 = 1_755_998_154
    let zipSha1 = "7c18a111293f1643b4f8278bee5cd00f57ef5c43"
    let fileCount = 123
    let minBytes: Int64 = 1_073_741_824
    let primaryUrl = "https://aka.doubaocdn.com/s/w5mMhNd6HL"
    let defaultUrl = "https://aka.doubaocdn.com/s/w5mMhNd6HL"
    let githubUrl = "https://github.com/shengtsxk/yunzhao-xiyue/releases/download/xiyuedian-v1.0.0/xiyuedian-pack-1.0.0.zip"
    let mirrors = ["https://ghfast.top/", "https://gh-proxy.com/", "https://ghproxy.net/", "https://mirror.ghproxy.com/"]
    private let fm = FileManager.default
    private let prefUrlKey = "xiyuedian_url"
    private let queue = DispatchQueue(label: "xiyue.install")
    private let lock = NSLock()
    private var jobId: String?
    private var cancelled = false
    private var urls: [String] = []
    private var urlIndex = 0
    private var session: URLSession?
    private var speed: Double = 0
    private var lastBytes: Int64 = 0
    private var lastTs: Double = 0
    private var lastEmit: Double = 0
    private weak var web: WKWebView?

    func attach(web: WKWebView) { self.web = web }

    var baseDir: URL { fm.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("xiyuedian", isDirectory: true) }
    var packDir: URL { baseDir.appendingPathComponent("pack", isDirectory: true) }
    var zipURL: URL { baseDir.appendingPathComponent(zipName + ".part") }
    var markerURL: URL { baseDir.appendingPathComponent("installed.json") }
    var customUrl: String { (UserDefaults.standard.string(forKey: prefUrlKey) ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

    private func readMarker() -> [String: Any]? {
        guard let data = try? Data(contentsOf: markerURL), let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return obj
    }

    func isInstalled() -> Bool {
        return fm.fileExists(atPath: markerURL.path)
            && fm.fileExists(atPath: packDir.appendingPathComponent("manifest.json").path)
            && fm.fileExists(atPath: packDir.appendingPathComponent("data/game.json").path)
    }

    func status() -> [String: Any] {
        let installed = isInstalled()
        var o: [String: Any] = [
            "supported": true,
            "installed": installed,
            "platform": "ios",
            "baseUrl": installed ? "xiyue://pack/" : "",
            "downloadDir": baseDir.path,
            "packDir": packDir.path,
            "pack": ["version": version, "fileName": zipName, "bytes": zipBytes, "fileCount": fileCount, "minBytes": minBytes],
            "version": version,
            "fileCount": 0,
            "totalBytes": 0,
            "installedAt": 0,
            "partialBytes": 0,
            "cachedBytes": 0,
            "customUrl": customUrl,
            "defaultUrl": defaultUrl,
            "mirrorPrefixes": mirrors,
            "localCandidates": [],
            "busy": false,
        ]
        if installed, let m = readMarker() {
            o["version"] = m["version"] as? String ?? version
            o["fileCount"] = m["fileCount"] ?? 0
            o["totalBytes"] = m["totalBytes"] ?? 0
            o["installedAt"] = m["installedAt"] ?? 0
        }
        if !installed {
            let sz = (try? fm.attributesOfItem(atPath: zipURL.path)[.size] as? NSNumber)?.int64Value ?? 0
            o["partialBytes"] = sz
        }
        let list: [String]
        if !customUrl.isEmpty { list = [customUrl, primaryUrl, githubUrl] } else { list = [primaryUrl, githubUrl] + mirrors.map { $0 + githubUrl } }
        o["urls"] = list
        lock.lock()
        let cur = jobId
        lock.unlock()
        if let cur = cur { o["busy"] = true; o["jobId"] = cur }
        return o
    }

    private func emit(_ payload: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(payload),
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { [weak self] in
            guard let web = self?.web else { return }
            let js = "window.inkXiyueProgress && window.inkXiyueProgress(\(json))"
            web.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func fail(_ msg: String, jobId explicitId: String? = nil) {
        lock.lock()
        let id = explicitId ?? jobId ?? ""
        if jobId == id { jobId = nil }
        lock.unlock()
        emit(["jobId": id, "phase": "error", "percent": 0, "message": msg])
    }

    // MARK: 下载

    func startInstall(jobId newId: String, overrideUrl: String) -> [String: Any] {
        lock.lock()
        if jobId != nil {
            lock.unlock()
            return ["started": false, "error": "曦月殿正在安装中，请稍候"]
        }
        jobId = newId
        cancelled = false
        lock.unlock()
        try? fm.createDirectory(at: baseDir, withIntermediateDirectories: true)
        let u = overrideUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        var list: [String]
        if !u.isEmpty { list = [u] }
        else if !customUrl.isEmpty { list = [customUrl] }
        else { list = [primaryUrl, githubUrl] + mirrors.map { $0 + githubUrl } }
        urls = list
        urlIndex = 0
        emit(["jobId": newId, "phase": "download", "percent": 2, "message": "正在连接最快的可用下载源…", "bytes": 0, "total": zipBytes])
        queue.async { [weak self] in self?.prepareDownload(jobId: newId) }
        return ["started": true, "jobId": newId]
    }

    private func prepareDownload(jobId: String) {
        lock.lock(); let isCancelled = cancelled; lock.unlock()
        if isCancelled { return }
        let existing = (try? fm.attributesOfItem(atPath: zipURL.path)[.size] as? NSNumber)?.int64Value ?? 0
        if existing == zipBytes {
            verifyAndExtract(jobId: jobId, source: "cache")
            return
        }
        if existing > 0 { try? fm.removeItem(at: zipURL) }
        beginDownload(jobId: jobId)
    }

    private func beginDownload(jobId: String) {
        lock.lock(); let isCancelled = cancelled; let idx = urlIndex; let list = urls; lock.unlock()
        if isCancelled { return }
        guard idx < list.count, let u = URL(string: list[idx]) else {
            nextUrlOrFail(jobId: jobId, reason: "没有可用的下载地址")
            return
        }
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 45
        cfg.timeoutIntervalForResource = 3 * 3600
        let s = URLSession(configuration: cfg, delegate: self, queue: nil)
        session = s
        speed = 0; lastBytes = 0; lastTs = Date().timeIntervalSince1970; lastEmit = 0
        s.downloadTask(with: u).resume()
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        let now = Date().timeIntervalSince1970
        if now - lastEmit < 0.4 { return }
        let dt = max(0.05, now - lastTs)
        let cur = Double(max(0, totalBytesWritten - lastBytes)) / dt
        speed = speed > 0 ? speed * 0.65 + cur * 0.35 : cur
        lastTs = now; lastBytes = totalBytesWritten; lastEmit = now
        let total = zipBytes
        let pct = min(80.0, 2.0 + Double(totalBytesWritten) / Double(max(1, total)) * 78.0)
        lock.lock(); let jid = jobId ?? ""; lock.unlock()
        var p: [String: Any] = [
            "jobId": jid, "phase": "download", "percent": pct,
            "bytes": totalBytesWritten, "total": total, "speed": speed,
            "message": String(format: "正在下载曦月殿内容包  %.1f / %.1f MB · %.2f MB/s",
                              Double(totalBytesWritten) / 1048576.0, Double(total) / 1048576.0, speed / 1048576.0),
        ]
        p["at"] = Int64(now * 1000)
        emit(p)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        lock.lock(); let isCancelled = cancelled; let jid = jobId ?? ""; let sourceList = urls; let idx = urlIndex; lock.unlock()
        if isCancelled { return }
        let dest = zipURL
        do {
            if fm.fileExists(atPath: dest.path) { try fm.removeItem(at: dest) }
            try fm.moveItem(at: location, to: dest)
        } catch {
            session.invalidateAndCancel()
            self.session = nil
            nextUrlOrFail(jobId: jid, reason: "保存下载文件失败：\(error.localizedDescription)")
            return
        }
        session.finishTasksAndInvalidate()
        self.session = nil
        let size = (try? fm.attributesOfItem(atPath: dest.path)[.size] as? NSNumber)?.int64Value ?? 0
        if size == zipBytes {
            let src = idx < sourceList.count ? sourceList[idx] : "download"
            verifyAndExtract(jobId: jid, source: src)
        } else {
            try? fm.removeItem(at: dest)
            nextUrlOrFail(jobId: jid, reason: "下载大小不符（\(size)/\(zipBytes)）")
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error = error else { return }
        let ns = error as NSError
        if ns.code == NSURLErrorCancelled { return }
        lock.lock(); let isCancelled = cancelled; let jid = jobId ?? ""; lock.unlock()
        if isCancelled { return }
        self.session = nil
        nextUrlOrFail(jobId: jid, reason: error.localizedDescription)
    }

    private func nextUrlOrFail(jobId: String, reason: String) {
        lock.lock()
        if cancelled { lock.unlock(); return }
        urlIndex += 1
        let more = urlIndex < urls.count
        lock.unlock()
        session?.invalidateAndCancel()
        session = nil
        if more { beginDownload(jobId: jobId) }
        else { fail("下载失败：\(reason)", jobId: jobId) }
    }

    func cancel(jobId target: String) -> [String: Any] {
        lock.lock()
        guard let cur = jobId, target.isEmpty || target == cur else {
            lock.unlock()
            return ["cancelled": false]
        }
        cancelled = true
        jobId = nil
        lock.unlock()
        session?.invalidateAndCancel()
        session = nil
        emit(["jobId": cur, "phase": "cancelled", "percent": 0, "message": "已取消安装"])
        return ["cancelled": true, "jobId": cur]
    }

    // MARK: 校验与解压

    private func sha1Hex(of url: URL) throws -> String {
        guard let fh = FileHandle(forReadingAtPath: url.path) else { throw XiyueError.message("无法读取内容包") }
        defer { try? fh.close() }
        var hasher = Insecure.SHA1()
        while true {
            let data = fh.readData(ofLength: 1024 * 1024)
            if data.isEmpty { break }
            hasher.update(data: data)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    private func verifyAndExtract(jobId: String, source: String) {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.lock.lock(); let isCancelled = self.cancelled; self.lock.unlock()
            if isCancelled { return }
            self.emit(["jobId": jobId, "phase": "verify", "percent": 80, "message": "正在校验内容包完整性…"])
            do {
                let zip = self.zipURL
                let size = (try? self.fm.attributesOfItem(atPath: zip.path)[.size] as? NSNumber)?.int64Value ?? 0
                guard size == self.zipBytes else { throw XiyueError.message("内容包大小不符（\(size)/\(self.zipBytes)）") }
                let sha = try self.sha1Hex(of: zip)
                guard sha.lowercased() == self.zipSha1.lowercased() else {
                    try? self.fm.removeItem(at: zip)
                    throw XiyueError.message("内容包 SHA-1 校验失败，请重试下载")
                }
                self.lock.lock(); let c1 = self.cancelled; self.lock.unlock()
                if c1 { return }
                let staging = self.baseDir.appendingPathComponent("staging", isDirectory: true)
                try? self.fm.removeItem(at: staging)
                try self.fm.createDirectory(at: staging, withIntermediateDirectories: true)
                try self.extractStoredZip(zip: zip, to: staging, jobId: jobId)
                self.lock.lock(); let c2 = self.cancelled; self.lock.unlock()
                if c2 { return }
                self.emit(["jobId": jobId, "phase": "validate", "percent": 97, "message": "正在核对内容包文件…"])
                let v = try self.validate(dir: staging)
                guard v.totalBytes >= self.minBytes else { throw XiyueError.message("内容包有效内容不足 1GB") }
                let pack = self.packDir
                if self.fm.fileExists(atPath: pack.path) { try self.fm.removeItem(at: pack) }
                try self.fm.moveItem(at: staging, to: pack)
                let marker: [String: Any] = [
                    "pack": "xiyuedian",
                    "version": self.version,
                    "installedAt": Int64(Date().timeIntervalSince1970 * 1000),
                    "source": "ios:\(source)",
                    "packBytes": self.zipBytes,
                    "fileCount": v.fileCount,
                    "totalBytes": v.totalBytes,
                    "sha1": self.zipSha1,
                ]
                let data = try JSONSerialization.data(withJSONObject: marker, options: [.prettyPrinted])
                try data.write(to: self.markerURL, options: .atomic)
                try? self.fm.removeItem(at: zip)
                self.lock.lock()
                if self.jobId == jobId { self.jobId = nil }
                self.lock.unlock()
                self.emit(["jobId": jobId, "phase": "done", "percent": 100, "message": "曦月殿已就绪", "installed": true])
            } catch {
                try? self.fm.removeItem(at: self.baseDir.appendingPathComponent("staging"))
                if let xe = error as? XiyueError, case .cancelled = xe { return }
                self.fail(XiyueError.describe(error), jobId: jobId)
            }
        }
    }

    private static func le16(_ d: Data, _ o: Int) -> UInt16 {
        return UInt16(d[o]) | (UInt16(d[o + 1]) << 8)
    }
    private static func le32(_ d: Data, _ o: Int) -> UInt32 {
        return UInt32(d[o]) | (UInt32(d[o + 1]) << 8) | (UInt32(d[o + 2]) << 16) | (UInt32(d[o + 3]) << 24)
    }
    private static func findEOCD(in d: Data) -> Int? {
        guard d.count >= 22 else { return nil }
        var i = d.count - 22
        while i >= 0 {
            if d[i] == 0x50 && d[i + 1] == 0x4b && d[i + 2] == 0x05 && d[i + 3] == 0x06 { return i }
            i -= 1
        }
        return nil
    }

    /// 内容包为 zip -0 存储格式（未压缩），直接按中央目录定位数据并流式复制
    private func extractStoredZip(zip: URL, to dest: URL, jobId: String) throws {
        guard let fh = FileHandle(forReadingAtPath: zip.path) else { throw XiyueError.message("无法读取内容包") }
        defer { try? fh.close() }
        let fileSize = try fh.seekToEnd()
        let tailLen = Int(min(fileSize, 65557))
        try fh.seek(toOffset: fileSize - UInt64(tailLen))
        let tail = fh.readData(ofLength: tailLen)
        guard let eocd = XiyueStore.findEOCD(in: tail) else { throw XiyueError.message("内容包格式异常（找不到目录）") }
        let cdSize = UInt64(XiyueStore.le32(tail, eocd + 12))
        let cdOffset = UInt64(XiyueStore.le32(tail, eocd + 16))
        let totalEntries = Int(XiyueStore.le16(tail, eocd + 10))
        try fh.seek(toOffset: cdOffset)
        let cd = fh.readData(ofLength: Int(cdSize))
        var p = 0
        var files: [(name: String, offset: UInt64, size: UInt64)] = []
        var dirs: [String] = []
        for _ in 0..<totalEntries {
            guard p + 46 <= cd.count, XiyueStore.le32(cd, p) == 0x02014b50 else { break }
            let method = XiyueStore.le16(cd, p + 10)
            let compSize = UInt64(XiyueStore.le32(cd, p + 20))
            let uncompSize = UInt64(XiyueStore.le32(cd, p + 24))
            let nameLen = Int(XiyueStore.le16(cd, p + 28))
            let extraLen = Int(XiyueStore.le16(cd, p + 30))
            let commentLen = Int(XiyueStore.le16(cd, p + 32))
            let localOff = UInt64(XiyueStore.le32(cd, p + 42))
            guard p + 46 + nameLen <= cd.count else { break }
            let nameData = cd.subdata(in: (p + 46)..<(p + 46 + nameLen))
            let name = String(data: nameData, encoding: .utf8) ?? ""
            p += 46 + nameLen + extraLen + commentLen
            if name.isEmpty || name.hasPrefix("/") || name.contains("..") { continue }
            if name.hasSuffix("/") { dirs.append(name); continue }
            guard method == 0 else { throw XiyueError.message("内容包压缩格式不受支持") }
            try fh.seek(toOffset: localOff)
            let lh = fh.readData(ofLength: 30)
            guard lh.count == 30, XiyueStore.le32(lh, 0) == 0x04034b50 else { throw XiyueError.message("内容包目录损坏") }
            let lNameLen = Int(XiyueStore.le16(lh, 26))
            let lExtraLen = Int(XiyueStore.le16(lh, 28))
            let dataOff = localOff + 30 + UInt64(lNameLen) + UInt64(lExtraLen)
            files.append((name, dataOff, min(compSize, uncompSize)))
        }
        let rootPath = dest.standardizedFileURL.path
        for d in dirs {
            let dir = dest.appendingPathComponent(d, isDirectory: true)
            if dir.standardizedFileURL.path.hasPrefix(rootPath + "/") {
                try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            }
        }
        let total = max(1, files.count)
        let emitEvery = max(1, total / 20)
        for (i, f) in files.enumerated() {
            self.lock.lock(); let isCancelled = self.cancelled; self.lock.unlock()
            if isCancelled { throw XiyueError.cancelled }
            let outURL = dest.appendingPathComponent(f.name)
            guard outURL.standardizedFileURL.path.hasPrefix(rootPath + "/") else { throw XiyueError.message("内容包包含非法路径") }
            try fm.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            if fm.fileExists(atPath: outURL.path) { try? fm.removeItem(at: outURL) }
            fm.createFile(atPath: outURL.path, contents: nil)
            guard let outFH = FileHandle(forWritingAtPath: outURL.path) else { throw XiyueError.message("无法写入文件：\(f.name)") }
            defer { try? outFH.close() }
            try fh.seek(toOffset: f.offset)
            var remaining = f.size
            while remaining > 0 {
                if cancelled { throw XiyueError.cancelled }
                let chunk = fh.readData(ofLength: Int(min(remaining, 1024 * 1024)))
                if chunk.isEmpty { break }
                outFH.write(chunk)
                remaining -= UInt64(chunk.count)
            }
            if (i + 1) % emitEvery == 0 || i + 1 == total {
                let pct = 82.0 + Double(i + 1) / Double(total) * 14.0
                emit(["jobId": jobId, "phase": "extract", "percent": pct, "message": "正在解压内容包…（\(i + 1) / \(total)）"])
            }
        }
    }

    private struct ValidateResult { let fileCount: Int; let totalBytes: Int64 }

    private func validate(dir: URL) throws -> ValidateResult {
        let mf = dir.appendingPathComponent("manifest.json")
        guard fm.fileExists(atPath: mf.path) else { throw XiyueError.message("内容包缺少 manifest.json") }
        let data = try Data(contentsOf: mf)
        guard let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let files = m["files"] as? [[String: Any]] else { throw XiyueError.message("内容包清单格式异常") }
        var total: Int64 = 0
        var count = 0
        for f in files {
            guard let rel = f["path"] as? String, !rel.isEmpty, !rel.hasPrefix("/"), !rel.contains("..") else {
                throw XiyueError.message("清单包含非法路径")
            }
            let pf = dir.appendingPathComponent(rel)
            var isDir: ObjCBool = false
            guard fm.fileExists(atPath: pf.path, isDirectory: &isDir), !isDir.boolValue else {
                throw XiyueError.message("内容包文件缺失：\(rel)")
            }
            let size = (try? fm.attributesOfItem(atPath: pf.path)[.size] as? NSNumber)?.int64Value ?? -1
            if let exp = f["bytes"] as? NSNumber, exp.int64Value >= 0, size != exp.int64Value {
                throw XiyueError.message("内容包文件大小不符：\(rel)")
            }
            total += size
            count += 1
        }
        guard fm.fileExists(atPath: dir.appendingPathComponent("data/game.json").path) else {
            throw XiyueError.message("内容包缺少 data/game.json")
        }
        return ValidateResult(fileCount: count, totalBytes: total)
    }

    // MARK: 管理操作

    func verify() -> [String: Any] {
        guard isInstalled() else { return ["installed": false, "ok": false, "reason": "未安装"] }
        do {
            let v = try validate(dir: packDir)
            guard v.totalBytes >= minBytes else { return ["installed": false, "ok": false, "reason": "内容包有效内容不足 1GB"] }
            let m = readMarker()
            return [
                "installed": true, "ok": true,
                "fileCount": v.fileCount, "totalBytes": v.totalBytes,
                "version": (m?["version"] as? String) ?? version,
                "installedAt": (m?["installedAt"] as? NSNumber)?.int64Value ?? 0,
            ]
        } catch {
            return ["installed": false, "ok": false, "reason": XiyueError.describe(error)]
        }
    }

    func remove(keepCache: Bool) -> [String: Any] {
        lock.lock(); let busy = jobId != nil; lock.unlock()
        if busy { return ["error": "正在安装中，无法卸载"] }
        try? fm.removeItem(at: packDir)
        try? fm.removeItem(at: baseDir.appendingPathComponent("staging"))
        try? fm.removeItem(at: markerURL)
        if !keepCache { try? fm.removeItem(at: zipURL) }
        return status()
    }

    func clearCache() -> [String: Any] {
        lock.lock(); let busy = jobId != nil; lock.unlock()
        if !busy { try? fm.removeItem(at: zipURL) }
        return status()
    }

    func setUrl(_ url: String) -> [String: Any] {
        let val = url.trimmingCharacters(in: .whitespacesAndNewlines)
        if !val.isEmpty && !(val.hasPrefix("http://") || val.hasPrefix("https://")) {
            return ["error": "下载地址需为 http(s) 链接"]
        }
        UserDefaults.standard.set(val, forKey: prefUrlKey)
        return status()
    }

    func openDir() -> [String: Any] {
        return ["ok": true, "path": baseDir.path]
    }
}

final class XiyueSchemeHandler: NSObject, WKURLSchemeHandler {
    private let store: XiyueStore
    init(store: XiyueStore) { self.store = store }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(XiyueError.message("无效地址"))
            return
        }
        var rel = url.path
        while rel.hasPrefix("/") { rel.removeFirst() }
        rel = rel.removingPercentEncoding ?? rel
        if rel.isEmpty { rel = "manifest.json" }
        let root = store.packDir
        let file = root.appendingPathComponent(rel)
        guard file.standardizedFileURL.path.hasPrefix(root.standardizedFileURL.path + "/") else {
            urlSchemeTask.didFailWithError(XiyueError.message("非法路径"))
            return
        }
        guard let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            urlSchemeTask.didFailWithError(XiyueError.message("未找到资源"))
            return
        }
        var status = 200
        var headers: [String: String] = [
            "Content-Type": XiyueSchemeHandler.mime(file.pathExtension),
            "Accept-Ranges": "bytes",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=3600",
        ]
        var body = data
        if let rangeHeader = urlSchemeTask.request.value(forHTTPHeaderField: "Range"),
           rangeHeader.hasPrefix("bytes="), !data.isEmpty {
            let spec = String(rangeHeader.dropFirst(6)).split(separator: ",").first.map(String.init) ?? ""
            let parts = spec.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
            if parts.count == 2 {
                var start = 0
                var end = data.count - 1
                if let s = Int(parts[0]) {
                    start = s
                    if let e = Int(parts[1]) { end = min(e, data.count - 1) }
                } else if let suffix = Int(parts[1]) {
                    start = max(0, data.count - suffix)
                }
                if start >= 0 && start <= end && start < data.count {
                    body = data.subdata(in: start..<(end + 1))
                    status = 206
                    headers["Content-Range"] = "bytes \(start)-\(end)/\(data.count)"
                }
            }
        }
        headers["Content-Length"] = "\(body.count)"
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)
            ?? URLResponse(url: url, mimeType: XiyueSchemeHandler.mime(file.pathExtension), expectedContentLength: body.count, textEncodingName: nil)
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(body)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) { }

    private static func mime(_ ext: String) -> String {
        switch ext.lowercased() {
        case "json": return "application/json"
        case "js": return "application/javascript"
        case "css": return "text/css"
        case "html": return "text/html"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "mp4": return "video/mp4"
        case "wav": return "audio/wav"
        case "mp3": return "audio/mpeg"
        case "ogg": return "audio/ogg"
        default: return "application/octet-stream"
        }
    }
}
