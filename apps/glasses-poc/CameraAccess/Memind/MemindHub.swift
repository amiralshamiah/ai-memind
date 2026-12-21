// Memind glasses proof of concept: the four tests and their log.
//  1. "Wer ist das?"  – a photo from the glasses on request, the person found on the phone, the first hint spoken
//  2. "Frag Memind"   – a question through the glasses' microphones, the answer whispered into the glasses
//  3. Ton             – a test sentence into the glasses' speakers, and the audio route
//  4. Ausdauer        – how long the stream runs, phone battery over time, errors from the glasses
// Memind stays silent unless asked: nothing here runs by itself.

import Foundation
import Observation
import UIKit

struct LogEntry: Identifiable, Sendable {
  let id = UUID()
  let time: Date
  let text: String
}

@Observable
@MainActor
final class MemindHub {
  static let shared = MemindHub()

  // MARK: - Settings (kept on the phone)

  var serverURL: String { didSet { save("serverURL", serverURL) } }
  var anonKey: String { didSet { save("anonKey", anonKey) } }
  var email: String { didSet { save("email", email) } }
  var code: String = ""
  /// Below this distance a face counts as recognised (Vision feature prints, smaller = more alike).
  var matchThreshold: Double { didSet { save("matchThreshold", String(matchThreshold)) } }

  // MARK: - State

  private(set) var session: MemindSession?
  private(set) var circle: CircleInfo?
  private(set) var busy: String?
  private(set) var log: [LogEntry] = []
  private(set) var lastPhoto: UIImage?
  private(set) var lastMatches: [FaceMatch] = []
  private(set) var transcript: String = ""
  private(set) var listening = false
  private(set) var lastAnswer: HintView?
  private(set) var streamingSince: Date?

  /// The camera screen of the sample app; set by `CameraViewModel` itself.
  @ObservationIgnored weak var camera: CameraViewModel?

  @ObservationIgnored private var photoWaiter: CheckedContinuation<Data, Error>?
  @ObservationIgnored private var references: [FaceReference]?
  @ObservationIgnored private let listener = SpeechListener()
  @ObservationIgnored private let speaker = Speaker()
  @ObservationIgnored private var monitor: Task<Void, Never>?

  private init() {
    let d = UserDefaults.standard
    serverURL = d.string(forKey: "memind.serverURL") ?? "http://192.168.178.123:54321"
    // the public anon key of the local Supabase development stack (the same for every local install)
    anonKey = d.string(forKey: "memind.anonKey")
      ?? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0"
    email = d.string(forKey: "memind.email") ?? "peter.brandt@demo.memind.test"
    matchThreshold = Double(d.string(forKey: "memind.matchThreshold") ?? "") ?? 0.75
  }

  private func save(_ key: String, _ value: String) {
    UserDefaults.standard.set(value, forKey: "memind.\(key)")
  }

  private var api: MemindAPI { MemindAPI(base: serverURL, anonKey: anonKey, token: session?.accessToken) }

  var isStreaming: Bool { camera?.isStreaming ?? false }

  func note(_ text: String) {
    log.insert(LogEntry(time: Date(), text: text), at: 0)
    if log.count > 300 { log.removeLast(log.count - 300) }
  }

  var logText: String {
    let f = DateFormatter()
    f.dateFormat = "HH:mm:ss"
    return log.reversed().map { "\(f.string(from: $0.time))  \($0.text)" }.joined(separator: "\n")
  }

  private func run(_ label: String, _ work: @escaping @MainActor () async throws -> Void) {
    guard busy == nil else { return }
    busy = label
    Task { @MainActor in
      do {
        try await work()
      } catch {
        note("Fehler (\(label)): \(error.localizedDescription)")
      }
      busy = nil
    }
  }

  private static func ms(since start: Date) -> Int { Int(Date().timeIntervalSince(start) * 1000) }

  // MARK: - Sign-in

  func sendCode() {
    run("Code") {
      try await self.api.sendCode(email: self.email)
      self.note("Code an \(self.email) geschickt (Postfach: Mailpit auf dem Mac, Port 54324).")
    }
  }

  func signIn() {
    run("Anmelden") {
      let session = try await self.api.verify(email: self.email, code: self.code.trimmingCharacters(in: .whitespaces))
      self.session = session
      self.code = ""
      let circles = try await self.api.myCircles()
      // patient mode runs in the person's own account
      self.circle = circles.first(where: { $0.role == "subject" }) ?? circles.first
      self.references = nil
      self.note("Angemeldet. Kreis: \(self.circle?.subjectName ?? "–") (\(self.circle?.role ?? "–"))")
    }
  }

  private func requireCircle() throws -> CircleInfo {
    guard session != nil, let circle else { throw MemindError.message("Bitte zuerst anmelden.") }
    return circle
  }

  // MARK: - Photo from the glasses (called by CameraViewModel)

  /// The sample app hands every captured photo here first; true = Memind asked for it.
  func consumePhoto(_ data: Data) -> Bool {
    guard let waiter = photoWaiter else { return false }
    photoWaiter = nil
    waiter.resume(returning: data)
    return true
  }

  func streamError(_ text: String) {
    note("Brille: \(text)")
  }

  private func capturePhoto() async throws -> Data {
    guard let camera, camera.isStreaming else {
      throw MemindError.message("Keine Vorschau aktiv. Starte im Hauptbildschirm die Sitzung und die Vorschau.")
    }
    return try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Data, Error>) in
      photoWaiter = continuation
      camera.capturePhoto()
      Task { @MainActor in
        try? await Task.sleep(for: .seconds(10))
        if let waiter = self.photoWaiter {
          self.photoWaiter = nil
          waiter.resume(throwing: MemindError.message("Kein Foto von der Brille erhalten (10 s)."))
        }
      }
    }
  }

  private func loadReferences(_ circle: CircleInfo) async throws -> [FaceReference] {
    if let references { return references }
    let people = try await api.closePeople(circleId: circle.circleId)
    var out: [FaceReference] = []
    // only people who consented, are alive and have a photo
    let usable = people.filter { ["granted", "not_required"].contains($0.consentStatus) && $0.lifeStatus == "living" }
    for p in usable {
      guard let path = p.photoPath else { continue }
      do {
        let data = try await api.photo(path: path)
        out.append(FaceReference(id: p.id, name: p.name, photo: data))
      } catch {
        note("Foto von \(p.name) nicht geladen: \(error.localizedDescription)")
      }
    }
    note("Vergleichsfotos geladen: \(out.count) von \(people.count) Menschen (nur mit Einwilligung und Foto).")
    references = out
    return out
  }

  // MARK: - Test 1: "Wer ist das?"

  func whoIsThat() {
    run("Wer ist das?") {
      let circle = try self.requireCircle()
      let t0 = Date()
      let photo = try await self.capturePhoto()
      self.lastPhoto = UIImage(data: photo)
      self.note("Foto von der Brille: \(Self.ms(since: t0)) ms, \(photo.count / 1024) KB")

      let refs = try await self.loadReferences(circle)
      let t1 = Date()
      let (faceFound, matches) = await FaceMatcher.rank(query: photo, references: refs)
      self.lastMatches = Array(matches.prefix(3))
      guard faceFound else {
        self.note("Kein Gesicht im Bild (\(Self.ms(since: t1)) ms).")
        self.speaker.say("Ich sehe gerade kein Gesicht.")
        return
      }
      let list = matches.prefix(3).map { "\($0.name) \(String(format: "%.2f", $0.distance))" }.joined(separator: ", ")
      self.note("Vergleich: \(Self.ms(since: t1)) ms · \(list)")

      guard let best = matches.first, Double(best.distance) <= self.matchThreshold else {
        // never guess: an unknown face is said to be unknown
        self.note("Niemand sicher erkannt (Schwelle \(String(format: "%.2f", self.matchThreshold))).")
        self.speaker.say("Diese Person kenne ich nicht.")
        return
      }
      let t2 = Date()
      let view = try await self.api.person(circleId: circle.circleId, personId: best.id)
      self.lastAnswer = view
      self.note("Hinweis vom Server: \(Self.ms(since: t2)) ms")
      try await self.speak(view)
      self.note("Gesamt \"Wer ist das?\": \(Self.ms(since: t0)) ms")
    }
  }

  // MARK: - Test 2: "Frag Memind"

  func toggleListening() {
    if listening {
      stopListeningAndAsk()
      return
    }
    run("Zuhören") {
      guard await SpeechListener.requestPermissions() else {
        throw MemindError.message("Mikrofon oder Spracherkennung nicht erlaubt (Einstellungen).")
      }
      try useGlassesAudio()
      self.transcript = ""
      let route = currentAudioRoute()
      self.note("Mikrofon: \(route.input)")
      try self.listener.start { text, final in
        Task { @MainActor in
          if !text.isEmpty { self.transcript = text }
          if final, self.listening { self.stopListeningAndAsk() }
        }
      }
      self.listening = true
    }
  }

  private func stopListeningAndAsk() {
    listening = false
    listener.stop()
    let question = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
    guard question.count >= 2 else {
      note("Nichts verstanden.")
      return
    }
    ask(question)
  }

  func ask(_ question: String) {
    run("Frag Memind") {
      let circle = try self.requireCircle()
      let t0 = Date()
      let view = try await self.api.ask(circleId: circle.circleId, question: question)
      self.lastAnswer = view
      self.note("„\(question)“ → \(view.status), \(Self.ms(since: t0)) ms")
      try await self.speak(view)
    }
  }

  func nextHint() {
    run("Nächster Hinweis") {
      guard let current = self.lastAnswer, current.level < current.maxLevel else { return }
      let view = try await self.api.next(requestId: current.requestId)
      self.lastAnswer = view
      try await self.speak(view)
    }
  }

  /// Says the newest step: in the cloned voice when the server allows it, else the device voice.
  private func speak(_ view: HintView) async throws {
    guard let step = view.steps.last else { return }
    if view.clonedVoice == true {
      let t0 = Date()
      do {
        let audio = try await api.speakHint(requestId: view.requestId, level: step.level)
        try speaker.play(audio)
        note("Eigene Stimme: \(Self.ms(since: t0)) ms → „\(step.text)“")
        return
      } catch {
        note("Eigene Stimme nicht verfügbar (\(error.localizedDescription)), Gerätestimme.")
      }
    }
    speaker.say(step.text)
    note("Gerätestimme → „\(step.text)“")
  }

  // MARK: - Test 3: sound

  func soundTest() {
    let route = currentAudioRoute()
    note("Ausgabe: \(route.output)")
    speaker.say("Hallo, hier ist Memind. Hörst du mich in der Brille?")
  }

  // MARK: - Test 4: endurance

  func startMonitoring() {
    guard monitor == nil else { return }
    UIDevice.current.isBatteryMonitoringEnabled = true
    monitor = Task { @MainActor in
      var lastBatteryNote = Date.distantPast
      while !Task.isCancelled {
        let streaming = self.isStreaming
        if streaming, self.streamingSince == nil {
          self.streamingSince = Date()
          self.note("Vorschau läuft.")
        } else if !streaming, let since = self.streamingSince {
          self.note("Vorschau beendet nach \(Int(Date().timeIntervalSince(since) / 60)) min.")
          self.streamingSince = nil
        }
        if Date().timeIntervalSince(lastBatteryNote) >= 300 {
          lastBatteryNote = Date()
          let level = UIDevice.current.batteryLevel
          if level >= 0 { self.note("iPhone-Akku: \(Int(level * 100)) %") }
        }
        try? await Task.sleep(for: .seconds(5))
      }
    }
  }
}
