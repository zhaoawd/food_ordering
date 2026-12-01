// A host test double for the SDK 53 public surface. Device acceptance uses the linked EXUpdates pod.
import Foundation

public enum CheckResult { case updateAvailable([String: Any]), noUpdateAvailable, rollBackToEmbedded, error }
public enum FetchResult { case success([String: Any]), failure, rollBackToEmbedded, error }
public struct Constants {
  public func toModuleConstantsMap() -> [String: Any?] { [:] }
}
public class AppController {
  public static let sharedInstance = AppController()
  public static func isInitialized() -> Bool { false }
  public var isActiveController: Bool { false }
  public func launchAssetUrl() -> URL? { nil }
  public func getConstantsForModule() -> Constants { Constants() }
  public func checkForUpdate(success: @escaping (CheckResult) -> Void, error: @escaping (Error) -> Void) {}
  public func fetchUpdate(success: @escaping (FetchResult) -> Void, error: @escaping (Error) -> Void) {}
}
