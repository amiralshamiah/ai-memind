// Memind glasses proof of concept: the few calls to the Memind backend (Supabase) this test app needs.
// Same backend and same Edge Functions as the web app; nothing here is specific to the glasses.

import Foundation

enum MemindError: LocalizedError {
  case message(String)
  case http(Int, String)

  var errorDescription: String? {
    switch self {
    case .message(let text): return text
    case .http(let status, let code): return "Server \(status): \(code)"
    }
  }
}

struct HintStep: Decodable, Sendable {
  let level: Int
  let text: String
}

/// What the `hints` function answers (same shape as in the web app).
struct HintView: Decodable, Sendable {
  let requestId: String
  let status: String
  let level: Int
  let maxLevel: Int
  let steps: [HintStep]
  let clonedVoice: Bool?
}

struct CircleInfo: Decodable, Sendable {
  let circleId: String
  let subjectName: String
  let role: String
}

struct ClosePerson: Decodable, Sendable {
  let id: String
  let name: String
  let relation: String?
  let photoPath: String?
  let consentStatus: String
  let lifeStatus: String
}

struct MemindSession: Sendable {
  let accessToken: String
  let userId: String
}

struct MemindAPI: Sendable {
  let base: String
  let anonKey: String
  let token: String?

  private static func decoder() -> JSONDecoder {
    let d = JSONDecoder()
    d.keyDecodingStrategy = .convertFromSnakeCase
    return d
  }

  private func url(_ path: String) throws -> URL {
    var b = base.trimmingCharacters(in: .whitespacesAndNewlines)
    while b.hasSuffix("/") { b.removeLast() }
    guard let u = URL(string: b + path) else { throw MemindError.message("Ungültige Server-Adresse: \(b)") }
    return u
  }

  /// One request; returns the body. Errors from the backend come back as their stable codes.
  private func send(_ path: String, method: String = "POST", json: Data? = nil, timeout: TimeInterval = 30) async throws -> Data {
    var req = URLRequest(url: try url(path), timeoutInterval: timeout)
    req.httpMethod = method
    req.setValue(anonKey, forHTTPHeaderField: "apikey")
    if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    if let json {
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = json
    }
    let (data, response) = try await URLSession.shared.data(for: req)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      let code = (obj?["error"] as? String) ?? (obj?["msg"] as? String) ?? (obj?["message"] as? String) ?? "error"
      throw MemindError.http(status, code)
    }
    return data
  }

  private func body(_ dict: [String: Any]) throws -> Data {
    try JSONSerialization.data(withJSONObject: dict)
  }

  // MARK: - Sign-in with the 6-digit code from the e-mail (same as the web app)

  func sendCode(email: String) async throws {
    _ = try await send("/auth/v1/otp", json: body(["email": email, "create_user": false]))
  }

  func verify(email: String, code: String) async throws -> MemindSession {
    let data = try await send("/auth/v1/verify", json: body(["type": "email", "email": email, "token": code]))
    guard
      let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      let token = obj["access_token"] as? String,
      let user = obj["user"] as? [String: Any],
      let id = user["id"] as? String
    else { throw MemindError.message("Anmeldung fehlgeschlagen") }
    return MemindSession(accessToken: token, userId: id)
  }

  // MARK: - Data

  func myCircles() async throws -> [CircleInfo] {
    let data = try await send("/rest/v1/rpc/my_circles", json: body([:]))
    return try Self.decoder().decode([CircleInfo].self, from: data)
  }

  func closePeople(circleId: String) async throws -> [ClosePerson] {
    let path = "/rest/v1/close_people?select=id,name,relation,photo_path,consent_status,life_status&circle_id=eq.\(circleId)"
    let data = try await send(path, method: "GET")
    return try Self.decoder().decode([ClosePerson].self, from: data)
  }

  /// A private photo through a short-lived signed URL.
  func photo(path: String) async throws -> Data {
    let encoded = path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path
    let data = try await send("/storage/v1/object/sign/photos/\(encoded)", json: body(["expiresIn": 600]))
    guard
      let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
      let signed = (obj["signedURL"] as? String) ?? (obj["signedUrl"] as? String)
    else { throw MemindError.message("Kein Foto-Link") }
    let full = signed.hasPrefix("http") ? signed : "/storage/v1" + (signed.hasPrefix("/") ? signed : "/" + signed)
    if full.hasPrefix("http"), let u = URL(string: full) {
      return try await URLSession.shared.data(from: u).0
    }
    return try await send(full, method: "GET")
  }

  // MARK: - Hints (the same Edge Function the patient mode uses)

  func ask(circleId: String, question: String) async throws -> HintView {
    let data = try await send("/functions/v1/hints", json: body(["action": "ask", "circle_id": circleId, "question": question]), timeout: 90)
    return try Self.decoder().decode(HintView.self, from: data)
  }

  func person(circleId: String, personId: String) async throws -> HintView {
    let data = try await send("/functions/v1/hints", json: body(["action": "person", "circle_id": circleId, "person_id": personId]))
    return try Self.decoder().decode(HintView.self, from: data)
  }

  func next(requestId: String) async throws -> HintView {
    let data = try await send("/functions/v1/hints", json: body(["action": "next", "request_id": requestId]))
    return try Self.decoder().decode(HintView.self, from: data)
  }

  /// The hint in the person's own cloned voice (only when consent and approval allow it; otherwise an error).
  func speakHint(requestId: String, level: Int) async throws -> Data {
    try await send("/functions/v1/voice", json: body(["action": "speak_hint", "request_id": requestId, "level": level]), timeout: 60)
  }
}
