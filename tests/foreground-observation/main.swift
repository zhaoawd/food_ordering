import Foundation

let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let mailbox = AutophoneForegroundMailbox(documents: root)
let nonce = String(repeating: "e", count: 32)
let challenge = String(repeating: "1", count: 32)
let next = String(repeating: "2", count: 32)
let requestFile = "autophone-foreground-request.json"
let receiptFile = "autophone-foreground-receipt.json"
let selected = "autophone-foreground-selection.json"
let selectorReceipt = "autophone-ui-eval-selection-receipt.json"
let now: Int64 = 1_800_000_000_000

func write(_ object: [String: Any], to file: String) throws {
  try JSONSerialization.data(withJSONObject: object).write(to: root.appendingPathComponent(file), options: .atomic)
}
func read(_ file: String) throws -> [String: Any] {
  return try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent(file))) as! [String: Any]
}
func ask(_ challenge: String, expires: Int64, selectedNonce: String = nonce) throws {
  try write(["schema_version": "autophone-foreground-request/v1", "challenge": challenge,
             "selection_nonce": selectedNonce, "expires_at_ms": expires], to: requestFile)
}
func unexpectedState() -> [String: Any]? { fatalError("invalid or repeated request reached UIKit") }
try mailbox.publishSession()
let session = try read("autophone-foreground-session.json")
precondition(session["process_instance"] as? String == mailbox.processInstance)
try ask(challenge, expires: now + 8_000)
try write(["schema_version": "ui-eval-selection-receipt/v1", "nonce": nonce], to: selectorReceipt)
try write(["process_instance": UUID().uuidString.lowercased(), "selection_nonce": nonce], to: selected)
mailbox.sample(now: now, state: unexpectedState)
try write(["process_instance": mailbox.processInstance, "selection_nonce": nonce], to: selected)
try ask(challenge, expires: now)
mailbox.sample(now: now, state: unexpectedState)
try ask(challenge, expires: now + 30_001)
mailbox.sample(now: now, state: unexpectedState)
try ask("invalid", expires: now + 8_000)
mailbox.sample(now: now, state: unexpectedState)
try ask(challenge, expires: now + 8_000, selectedNonce: String(repeating: "c", count: 32))
mailbox.sample(now: now, state: unexpectedState)
precondition(!FileManager.default.fileExists(atPath: root.appendingPathComponent(receiptFile).path))

try ask(challenge, expires: now + 8_000)
mailbox.sample(now: now) { nil }
precondition(!FileManager.default.fileExists(atPath: root.appendingPathComponent(receiptFile).path))
mailbox.sample(now: now) { ["key_window_is_app_window": true, "pid": 21, "application_state": 0] }
let proof = try read(receiptFile)
precondition(proof["challenge"] as? String == challenge && proof["selection_nonce"] as? String == nonce)
precondition(proof["process_instance"] as? String == mailbox.processInstance && proof["sampled_at_ms"] as? Int64 == now)
precondition(proof["schema_version"] as? String == "autophone-foreground-receipt/v1")
mailbox.sample(now: now + 1, state: unexpectedState)
try ask(next, expires: now + 8_000)
mailbox.sample(now: now + 1) { ["key_window_is_app_window": false, "pid": 21, "application_state": 1] }
let inactive = try read(receiptFile)
precondition(inactive["challenge"] as? String == next && inactive["key_window_is_app_window"] as? Bool == false)
try ask(challenge, expires: now + 8_000)
mailbox.sample(now: now + 2, state: unexpectedState)
let relaunched = AutophoneForegroundMailbox(documents: root)
try relaunched.publishSession()
precondition(relaunched.processInstance != mailbox.processInstance)
relaunched.sample(now: now + 2, state: unexpectedState)
