import Foundation

typealias Loader = FoodOrderingCandidateLoader
let session = UUID().uuidString.lowercased()
func command(_ id: String, _ operation: String, _ current: String) throws -> Data {
  try JSONSerialization.data(withJSONObject: ["id": id, "operation": operation, "session_id": current])
}
for action in ["check", "fetch"] {
  let body = try command("host.a-1", action, session)
  precondition(Loader.command(body, session: session)?.0 == "host.a-1")
  precondition(Loader.command(body, session: session)?.1 == action)
  precondition(Loader.command(body, session: "a-new-process") == nil)
}
for id in ["", "../another-name", "a/b", "a\n", ".a", String(repeating: "x", count: 121)] {
  let data = try command(id, "check", session)
  precondition(Loader.command(data, session: session) == nil)
}
let unknown = try command("x", "reload", session)
precondition(Loader.command(unknown, session: session) == nil)
let withoutSession = Data(#"{"id":"x","operation":"check"}"#.utf8)
precondition(Loader.command(withoutSession, session: session) == nil)

let declared = ["key": "abc", "hash": "signed-hash", "fileExtension": ".png"]
let locations = ["abc": "file:///test/asset-1", "fallback-only": "file:///test/backup"]
func values(_ manifest: [[String: String]], _ map: [String: String]) -> [String: Any] {
  ["manifest": ["assets": manifest], "localAssets": map]
}
let expected = ["abc": "/test/asset-1"]
precondition(Loader.assetPaths(embedded: false, values: values([declared], locations)) == expected)
precondition(Loader.assetPaths(embedded: false, values: values([declared, declared], locations)) == expected)
let conflicting = ["key": "abc", "hash": "different-hash", "fileExtension": ".png"]
precondition(Loader.assetPaths(embedded: false, values: values([declared, conflicting], locations)) == nil)
precondition(Loader.assetPaths(embedded: false, values: values([declared], [:])) == nil)
precondition(Loader.assetPaths(embedded: false, values: values([declared], ["abc": "https://example.org/asset"])) == nil)
precondition(Loader.assetPaths(embedded: true, values: [:]) == [:])

let bundleA = URL(fileURLWithPath: "/test/actually-loaded.bundle")
let bundleB = URL(fileURLWithPath: "/test/other.bundle")
let module = NSObject()
let source: FoodOrderingReactSource = (module, bundleA)
let load = FoodOrderingReactLoad()
precondition(load.evidence(current: source, selected: bundleA, observedAt: 9) == nil)
load.completed(source, at: 10)
precondition(load.evidence(current: source, selected: bundleB, observedAt: 10) == nil)
precondition(load.evidence(current: (module, bundleB), selected: bundleB, observedAt: 10) == nil)
precondition(load.evidence(current: (NSObject(), bundleA), selected: bundleA, observedAt: 10) == nil)
precondition(load.evidence(current: source, selected: bundleA, observedAt: 9) == nil)
let observed = load.evidence(current: source, selected: bundleA, observedAt: 12)
precondition(observed?["rn_load_complete"] as? Bool == true)
precondition(observed?["rn_loaded_bundle_path"] as? String == bundleA.path)
precondition(observed?["rn_load_completed_uptime_ms"] as? UInt64 == 10)
precondition(observed?["observed_uptime_ms"] as? UInt64 == 12)
load.completed(source, at: 15)
precondition(load.evidence(current: source, selected: bundleA, observedAt: 16) == nil)
let missing = FoodOrderingReactLoad()
missing.completed(nil, at: 1)
precondition(missing.evidence(current: source, selected: bundleA, observedAt: 5) == nil)
let reloaded = FoodOrderingReactLoad()
reloaded.completed(source, at: 8)
reloaded.invalidate()
precondition(reloaded.evidence(current: source, selected: bundleA, observedAt: 10) == nil)
