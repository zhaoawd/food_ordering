import Foundation

// Only the verification Expo prebuild includes this source in the app.
final class AutophoneForegroundMailbox {
  private let documents: URL
  let processInstance = UUID().uuidString.lowercased()
  private var answered: [String: Int64] = [:]

  init(documents: URL) { self.documents = documents }

  private func object(_ file: String) -> [String: Any]? {
    let url = documents.appendingPathComponent(file)
    guard let metadata = try? url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey]),
          metadata.isRegularFile == true, metadata.isSymbolicLink == false,
          let size = metadata.fileSize, size <= 2048,
          let handle = try? FileHandle(forReadingFrom: url) else { return nil }
    defer { try? handle.close() }
    guard let data = try? handle.read(upToCount: 2049), data.count <= 2048 else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  private func write(_ object: [String: Any], to file: String) throws {
    let data = try JSONSerialization.data(withJSONObject: object)
    try data.write(to: documents.appendingPathComponent(file), options: .atomic)
  }

  func publishSession() throws {
    try write(["process_instance": processInstance], to: "autophone-foreground-session.json")
  }

  private static func token(_ value: String) -> Bool {
    let bytes = value.utf8
    return bytes.count == 32 && bytes.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
  }

  func sample(now: Int64, state: () -> [String: Any]?) {
    guard let request = object("autophone-foreground-request.json"),
          Set(request.keys) == ["schema_version", "challenge", "selection_nonce", "expires_at_ms"],
          request["schema_version"] as? String == "autophone-foreground-request/v1",
          let challenge = request["challenge"] as? String, Self.token(challenge),
          let nonce = request["selection_nonce"] as? String,
          Self.token(nonce.hasPrefix("w1-") ? String(nonce.dropFirst(3)) : nonce),
          let expires = request["expires_at_ms"] as? Int64, expires > now, expires <= now + 30_000
    else { return }
    answered = answered.filter { $0.value > now }
    guard answered[challenge] == nil, answered.count < 128,
          let selection = object("autophone-foreground-selection.json"),
          selection["process_instance"] as? String == processInstance,
          selection["selection_nonce"] as? String == nonce,
          let receipt = object("autophone-ui-eval-selection-receipt.json"),
          receipt["schema_version"] as? String == "ui-eval-selection-receipt/v1",
          receipt["nonce"] as? String == nonce,
          var result = state() else { return }
    result["schema_version"] = "autophone-foreground-receipt/v1"
    result["selection_nonce"] = nonce
    result["challenge"] = challenge
    result["process_instance"] = processInstance
    result["sampled_at_ms"] = now
    do {
      try write(result, to: "autophone-foreground-receipt.json")
      answered[challenge] = expires
    } catch { return }
  }
}

#if canImport(UIKit)
import UIKit

@MainActor
final class AutophoneForegroundObservation: NSObject {
  static let shared = AutophoneForegroundObservation()
  private var mailbox: AutophoneForegroundMailbox?
  private weak var window: UIWindow?
  private var timer: Timer?
  private var activationGeneration = 0

  func bind(_ window: UIWindow) {
    guard Bundle.main.bundleIdentifier == "com.autophone.foodorderingdemo.v2",
          Bundle.main.object(forInfoDictionaryKey: "AutophoneForegroundObservationProtocol") as? String
            == "autophone-foreground/v1",
          let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
    else { return }
    if self.window !== window { activationGeneration += 1 }
    self.window = window
    if mailbox == nil {
      let channel = AutophoneForegroundMailbox(documents: directory)
      do { try channel.publishSession() } catch { return }
      mailbox = channel
    }
    if timer == nil {
      let notifications = [UIApplication.willResignActiveNotification, UIApplication.didBecomeActiveNotification,
                           UIApplication.didEnterBackgroundNotification, UIApplication.willEnterForegroundNotification,
                           UIScene.willDeactivateNotification, UIScene.didActivateNotification,
                           UIScene.didEnterBackgroundNotification, UIScene.willEnterForegroundNotification,
                           UIWindow.didBecomeKeyNotification, UIWindow.didResignKeyNotification]
      for name in notifications {
        NotificationCenter.default.addObserver(self, selector: #selector(changed(_:)), name: name, object: nil)
      }
      let tick = Timer(timeInterval: 0.2, target: self, selector: #selector(sample), userInfo: nil, repeats: true)
      RunLoop.main.add(tick, forMode: .common)
      timer = tick
    }
  }

  @objc private func changed(_ note: Notification) {
    if let scene = note.object as? UIScene, scene !== window?.windowScene { return }
    if let changedWindow = note.object as? UIWindow, changedWindow !== window { return }
    activationGeneration += 1
  }

  @objc private func sample() {
    mailbox?.sample(now: Int64(Date().timeIntervalSince1970 * 1000)) { [weak self] in
      guard let window = self?.window, let scene = window.windowScene,
            let delegate = scene.delegate as? AutophoneSceneDelegate, delegate.window === window,
            let app = UIApplication.shared.delegate as? AppDelegate, app.window === window,
            let generation = self?.activationGeneration, let identifier = Bundle.main.bundleIdentifier else { return nil }
      return ["bundle_id": identifier, "pid": ProcessInfo.processInfo.processIdentifier,
              "activation_generation": generation,
              "application_state": UIApplication.shared.applicationState.rawValue,
              "key_window_scene_activation_state": scene.activationState.rawValue,
              "key_window_scene_class": NSStringFromClass(type(of: scene)),
              "key_window_is_app_window": window.isKeyWindow]
    }
  }
}
#endif
