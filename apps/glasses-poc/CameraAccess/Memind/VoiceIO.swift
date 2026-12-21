// Memind glasses proof of concept: listening through the glasses' microphones and speaking into their
// speakers. The glasses act as a Bluetooth headset (HFP), so iOS can route both directions to them.

import AVFoundation
import Foundation
import Speech

/// The current audio route, e.g. "Ray-Ban Meta (BluetoothHFP)".
@MainActor
func currentAudioRoute() -> (input: String, output: String) {
  let route = AVAudioSession.sharedInstance().currentRoute
  let input = route.inputs.map { "\($0.portName) (\($0.portType.rawValue))" }.joined(separator: ", ")
  let output = route.outputs.map { "\($0.portName) (\($0.portType.rawValue))" }.joined(separator: ", ")
  return (input.isEmpty ? "–" : input, output.isEmpty ? "–" : output)
}

/// Prefer the glasses for input and output.
@MainActor
func useGlassesAudio() throws {
  let session = AVAudioSession.sharedInstance()
  try session.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothHFP, .allowBluetoothA2DP])
  try session.setActive(true)
  if let glasses = session.availableInputs?.first(where: { $0.portType == .bluetoothHFP }) {
    try session.setPreferredInput(glasses)
  }
}

/// German speech recognition on the phone, fed with audio from the glasses' microphones.
final class SpeechListener: @unchecked Sendable {
  private let engine = AVAudioEngine()
  private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "de-DE"))
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?

  static func requestPermissions() async -> Bool {
    let speech = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
      SFSpeechRecognizer.requestAuthorization { status in
        continuation.resume(returning: status == .authorized)
      }
    }
    let microphone = await AVAudioApplication.requestRecordPermission()
    return speech && microphone
  }

  /// Starts listening; `onText` gets the running transcript and `true` once it is final.
  func start(onText: @escaping @Sendable (String, Bool) -> Void) throws {
    guard let recognizer, recognizer.isAvailable else {
      throw MemindError.message("Spracherkennung (Deutsch) ist gerade nicht verfügbar.")
    }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
    self.request = request

    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw MemindError.message("Kein Mikrofon verfügbar.")
    }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      self?.request?.append(buffer)
    }
    engine.prepare()
    try engine.start()

    task = recognizer.recognitionTask(with: request) { result, error in
      if let result {
        onText(result.bestTranscription.formattedString, result.isFinal)
      } else if error != nil {
        onText("", true)
      }
    }
  }

  func stop() {
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    request?.endAudio()
    request = nil
  }

  func cancel() {
    stop()
    task?.cancel()
    task = nil
  }
}

/// Speaks into the glasses: the cloned voice (audio from the server) or the device voice.
@MainActor
final class Speaker {
  private var player: AVAudioPlayer?
  private let synthesizer = AVSpeechSynthesizer()

  func play(_ audio: Data) throws {
    try useGlassesAudio()
    let player = try AVAudioPlayer(data: audio)
    self.player = player
    player.play()
  }

  func say(_ text: String) {
    try? useGlassesAudio()
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = AVSpeechSynthesisVoice(language: "de-DE")
    utterance.rate = 0.47
    synthesizer.speak(utterance)
  }

  func stop() {
    player?.stop()
    synthesizer.stopSpeaking(at: .immediate)
  }
}
