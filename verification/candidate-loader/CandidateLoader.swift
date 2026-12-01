import Foundation
import Network
import EXUpdates

typealias FoodOrderingReactSource = (module: NSObject, url: URL)

// This shell supports one cold React Native instance per process.
final class FoodOrderingReactLoad {
  private weak var module: NSObject?
  private var path: String?
  private var completedAt: UInt64?
  private var sawCompletion = false
  private var invalidated = false

  var hasCompleted: Bool { !invalidated && completedAt != nil }

  func invalidate() { invalidated = true }

  func completed(_ source: FoodOrderingReactSource?, at uptime: UInt64) {
    guard !sawCompletion else { invalidate(); return }
    sawCompletion = true
    guard let source = source, source.url.isFileURL else { return }
    module = source.module
    path = source.url.standardizedFileURL.path
    completedAt = uptime
  }

  func evidence(current: FoodOrderingReactSource?, selected: URL, observedAt uptime: UInt64) -> [String: Any]? {
    guard !invalidated, let current = current, let module = module, current.module === module,
          current.url.isFileURL, selected.isFileURL, let path = path,
          current.url.standardizedFileURL.path == path, selected.standardizedFileURL.path == path,
          let completedAt = completedAt, completedAt <= uptime else { return nil }
    return ["rn_load_complete": true, "rn_loaded_bundle_path": path,
            "rn_load_completed_uptime_ms": completedAt, "observed_uptime_ms": uptime]
  }
}

// Compiled into the candidate verification shell by its Expo config plugin.
final class FoodOrderingCandidateLoader {
  static let shared = FoodOrderingCandidateLoader()
  private let session = UUID().uuidString.lowercased()
  private let reactLoad = FoodOrderingReactLoad()
  private var notificationTokens: [NSObjectProtocol] = []
  private var listener: NWListener?
  private var timer: Timer?
  private var hasPublishedIdentity = false
  private var commandInFlight = false
  private let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
  private let clock: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
  }()

  func start() {
    guard notificationTokens.isEmpty else { return }
    let center = NotificationCenter.default
    notificationTokens.append(center.addObserver(forName: Notification.Name("RCTInstanceDidLoadBundle"),
                                                object: nil, queue: nil) { [weak self] _ in
      // RN posts this callback on its JS queue after evaluateJavaScript returns.
      let uptime = DispatchTime.now().uptimeNanoseconds / 1_000_000
      DispatchQueue.main.async {
        self?.reactLoad.completed(Self.currentReactSource(), at: uptime)
      }
    })
    notificationTokens.append(center.addObserver(forName: Notification.Name("RCTTriggerReloadCommandNotification"),
                                                object: nil, queue: .main) { [weak self] _ in
      self?.reactLoad.invalidate()
    })
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: 8766)
    guard listener == nil, let server = try? NWListener(using: parameters) else { return }
    listener = server
    server.newConnectionHandler = { [weak self] connection in
      connection.start(queue: .main)
      // A partial request must not hold a connection indefinitely.
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak connection] in connection?.cancel() }
      self?.receive(connection, bytes: Data())
    }
    server.stateUpdateHandler = { [weak self] state in
      guard let self = self else { return }
      switch state {
      case .ready:
        self.timer = Timer.scheduledTimer(withTimeInterval: 0.35, repeats: true) { [weak self] _ in self?.poll() }
      case .failed, .cancelled:
        self.timer?.invalidate()
        self.timer = nil
      default: break
      }
    }
    server.start(queue: .main)
  }

  private func receive(_ connection: NWConnection, bytes: Data) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 4096 - bytes.count) { part, _, finished, error in
      guard error == nil, let part = part, !part.isEmpty else { connection.cancel(); return }
      let data = bytes + part
      if let end = data.range(of: Data("\r\n\r\n".utf8)),
         let headers = String(data: data[..<end.lowerBound], encoding: .utf8),
         let line = headers.components(separatedBy: "\r\n").first {
        let fields = line.components(separatedBy: " ")
        let prefix = "/v1/active?nonce="
        guard fields.count == 3, fields[0] == "GET", fields[1].hasPrefix(prefix),
              ["HTTP/1.0", "HTTP/1.1"].contains(fields[2]) else {
          self.respond(connection, "400 Bad Request", [:]); return
        }
        let nonce = String(fields[1].dropFirst(prefix.count))
        guard nonce.utf8.count == 32, nonce.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
          self.respond(connection, "400 Bad Request", [:]); return
        }
        guard let active = self.active(nonce: nonce) else {
          self.respond(connection, "503 Service Unavailable", [:]); return
        }
        self.respond(connection, "200 OK", active)
      } else if !finished && data.count < 4096 {
        self.receive(connection, bytes: data)
      } else {
        self.respond(connection, "400 Bad Request", [:])
      }
    }
  }

  private func respond(_ connection: NWConnection, _ status: String, _ body: [String: Any]) {
    guard let json = try? JSONSerialization.data(withJSONObject: body) else { connection.cancel(); return }
    let headers = "HTTP/1.1 \(status)\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: \(json.count)\r\nConnection: close\r\n\r\n"
    connection.send(content: Data(headers.utf8) + json, completion: .contentProcessed { _ in connection.cancel() })
  }

  private func constants() -> [String: Any]? {
    guard AppController.isInitialized() else { return nil }
    let controller = AppController.sharedInstance
    guard controller.isActiveController, controller.launchAssetUrl() != nil else { return nil }
    let values = controller.getConstantsForModule().toModuleConstantsMap().compactMapValues { $0 }
    guard values["isEnabled"] as? Bool == true, values["isEmergencyLaunch"] as? Bool == false else { return nil }
    return values
  }

  // SDK localAssets also contains assets from the embedded fallback. Select the active manifest's members.
  static func assetPaths(embedded: Bool, values: [String: Any]) -> [String: String]? {
    if embedded { return [:] }
    guard let manifest = values["manifest"] as? [String: Any],
          let assets = manifest["assets"] as? [[String: Any]],
          let locations = values["localAssets"] as? [String: String] else { return nil }
    var files: [String: String] = [:]
    var declarations: [String: NSDictionary] = [:]
    for asset in assets {
      guard let key = asset["key"] as? String, let raw = locations[key],
            let url = URL(string: raw), url.isFileURL else { return nil }
      let declaration = NSDictionary(dictionary: asset)
      if let previous = declarations[key], !previous.isEqual(declaration) { return nil }
      declarations[key] = declaration
      files[key] = url.standardizedFileURL.path
    }
    return files
  }

  private static func currentReactSource() -> FoodOrderingReactSource? {
#if os(iOS)
    // RCTHost is an Objective-C++ type. Both getters used through KVC below are public.
    guard let root = (UIApplication.shared.delegate as? AppDelegate)?.reactNativeFactory?.rootViewFactory,
          root.responds(to: NSSelectorFromString("reactHost")),
          let host = root.value(forKey: "reactHost") as? NSObject,
          host.responds(to: NSSelectorFromString("moduleRegistry")),
          let registry = host.value(forKey: "moduleRegistry") as? RCTModuleRegistry,
          let source = registry.module(forName: "SourceCode") as? NSObject,
          source.responds(to: NSSelectorFromString("constantsToExport")),
          let fields = source.value(forKey: "constantsToExport") as? [String: Any],
          let raw = fields["scriptURL"] as? String, let url = URL(string: raw), url.isFileURL else { return nil }
    return (source, url)
#else
    return nil
#endif
  }

  private func active(nonce: String) -> [String: Any]? {
    guard reactLoad.hasCompleted, let values = constants(),
          let id = values["updateId"] as? String, let uuid = UUID(uuidString: id),
          let runtime = values["runtimeVersion"] as? String, !runtime.isEmpty,
          let embedded = values["isEmbeddedLaunch"] as? Bool,
          let launch = AppController.sharedInstance.launchAssetUrl(), launch.isFileURL,
          let rn = reactLoad.evidence(current: Self.currentReactSource(), selected: launch,
                                      observedAt: DispatchTime.now().uptimeNanoseconds / 1_000_000),
          let files = Self.assetPaths(embedded: embedded, values: values),
          let bundle = Bundle.main.bundleIdentifier else { return nil }
    var observation: [String: Any] = ["schema_version": "food-ordering-v2-native-launch/v1", "nonce": nonce, "pid": getpid(),
            "session_id": session, "bundle_id": bundle, "runtime_version": runtime,
            "update_id": uuid.uuidString.lowercased(), "is_embedded": embedded,
            "launch_asset_path": launch.standardizedFileURL.path, "asset_files": files]
#if os(iOS)
    observation["foreground_active"] = UIApplication.shared.applicationState == .active &&
      UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.contains { scene in
        scene.activationState == .foregroundActive && scene.windows.contains { $0.isKeyWindow }
      }
#endif
    return observation.merging(rn) { _, actual in actual }
  }

  private func write(_ object: [String: Any], to file: URL) throws {
    try JSONSerialization.data(withJSONObject: object).write(to: file, options: .atomic)
  }

  private func publishIdentity(_ values: [String: Any]) throws {
    let identityFields = ["isEnabled", "isEmbeddedLaunch", "isEmergencyLaunch", "runtimeVersion", "updateId"]
    var identity = values.filter { identityFields.contains($0.key) }
    if let id = identity["updateId"] as? String { identity["updateId"] = id.lowercased() }
    try write(["schema_version": "autophone-rnu-readback/v1", "evidence_role": "identity_only",
               "source": "expo_updates_native_constants_self_report", "independent_file_hashes_available": false,
               "observed_at": clock.string(from: Date()), "session_id": session, "native_constants": identity],
              to: documents.appendingPathComponent("autophone-rnu-readback.json"))
  }

  static func command(_ data: Data, session: String) -> (String, String)? {
    guard data.count <= 2048, let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: String],
          Set(request.keys) == ["id", "operation", "session_id"], request["session_id"] == session,
          let id = request["id"], id.utf8.count <= 120,
          id.range(of: #"^[A-Za-z0-9][A-Za-z0-9._-]*\z"#, options: .regularExpression) != nil,
          let op = request["operation"], ["check", "fetch"].contains(op) else { return nil }
    return (id, op)
  }

  private func poll() {
    guard !commandInFlight, let values = constants() else { return }
    do {
      if !hasPublishedIdentity { try publishIdentity(values); hasPublishedIdentity = true }
      let input = documents.appendingPathComponent("autophone-rnu-command.json")
      guard let size = try? input.resourceValues(forKeys: [.fileSizeKey]).fileSize,
            size <= 2048, let (id, op) = Self.command(try Data(contentsOf: input), session: session) else { return }
      let directory = documents.appendingPathComponent("autophone-rnu-commands", isDirectory: true)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let receipt = directory.appendingPathComponent(id + ".json")
      guard !FileManager.default.fileExists(atPath: receipt.path), reactLoad.hasCompleted,
            let launch = AppController.sharedInstance.launchAssetUrl(),
            reactLoad.evidence(current: Self.currentReactSource(), selected: launch,
                               observedAt: DispatchTime.now().uptimeNanoseconds / 1_000_000) != nil else { return }
      let base: [String: Any] = ["schema_version": "autophone-rnu-command/v1", "command_id": id,
                                 "operation": op, "evidence_role": "identity_only", "session_id": session,
                                 "pid": getpid()]
      try write(base.merging(["status": "running"]) { _, new in new }, to: receipt)
      commandInFlight = true
      perform(op) { result in
        DispatchQueue.main.async {
          defer { self.commandInFlight = false }
          do {
            if let current = self.constants() { try self.publishIdentity(current) }
            var final = base
            final["status"] = result == nil ? "failed" : "succeeded"
            final["result"] = result
            try self.write(final, to: receipt)
          } catch { NSLog("Candidate command receipt write failed: %@", error.localizedDescription) }
        }
      }
    } catch { NSLog("Candidate command IO failed: %@", error.localizedDescription) }
  }

  private func perform(_ op: String, completion: @escaping ([String: Any]?) -> Void) {
    let controller = AppController.sharedInstance
    if op == "check" {
      controller.checkForUpdate(success: { result in
        switch result {
        case .updateAvailable(let manifest): completion(Self.result("isAvailable", manifest))
        case .noUpdateAvailable: completion(["isAvailable": false])
        case .rollBackToEmbedded, .error: completion(nil)
        }
      }, error: { _ in completion(nil) })
    } else {
      controller.fetchUpdate(success: { result in
        switch result {
        case .success(let manifest): completion(Self.result("isNew", manifest))
        case .failure: completion(["isNew": false])
        case .rollBackToEmbedded, .error: completion(nil)
        }
      }, error: { _ in completion(nil) })
    }
  }

  private static func result(_ field: String, _ manifest: [String: Any]) -> [String: Any]? {
    guard let id = manifest["id"] as? String, let uuid = UUID(uuidString: id) else { return nil }
    return [field: true, "manifest": ["id": uuid.uuidString.lowercased()]]
  }
}
