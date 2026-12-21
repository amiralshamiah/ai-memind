// Memind glasses proof of concept: the test screen. Opened with the "Memind" button over the camera screen.

import SwiftUI

/// The small button that opens the Memind test screen.
struct MemindLauncher: View {
  @State private var open = false

  var body: some View {
    Button {
      open = true
    } label: {
      Label("Memind", systemImage: "brain.head.profile")
        .font(.headline)
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(.thinMaterial, in: Capsule())
    }
    .padding(.top, 56)
    .padding(.leading, 14)
    .accessibilityIdentifier("memind_button")
    .sheet(isPresented: $open) {
      MemindView(hub: MemindHub.shared)
    }
  }
}

struct MemindView: View {
  @Bindable var hub: MemindHub
  @State private var typedQuestion = ""

  var body: some View {
    NavigationStack {
      Form {
        connection
        glasses
        whoIsThat
        askMemind
        sound
        logSection
      }
      .navigationTitle("Memind · Brillen-Test")
      .navigationBarTitleDisplayMode(.inline)
      .overlay(alignment: .top) {
        if let busy = hub.busy {
          Label("\(busy) …", systemImage: "hourglass")
            .font(.footnote.bold())
            .padding(8)
            .background(.yellow.opacity(0.9), in: Capsule())
            .padding(.top, 4)
        }
      }
      .onAppear { hub.startMonitoring() }
    }
  }

  // MARK: - Sections

  private var connection: some View {
    Section("1 · Verbindung zu Memind") {
      if let circle = hub.circle {
        Label("Angemeldet · Kreis: \(circle.subjectName)", systemImage: "checkmark.seal.fill")
          .foregroundStyle(.green)
      }
      TextField("Server (Mac im WLAN), z. B. http://192.168.178.123:54321", text: $hub.serverURL)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .keyboardType(.URL)
      TextField("E-Mail", text: $hub.email)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .keyboardType(.emailAddress)
      HStack {
        Button("Code senden") { hub.sendCode() }
        Spacer()
        TextField("6-stelliger Code", text: $hub.code)
          .keyboardType(.numberPad)
          .frame(maxWidth: 150)
        Button("Anmelden") { hub.signIn() }
          .disabled(hub.code.count < 6)
      }
      DisclosureGroup("Erweitert") {
        SecureField("Anon-Key (lokal: Standardwert)", text: $hub.anonKey)
      }
    }
  }

  private var glasses: some View {
    Section("2 · Brille") {
      Label(
        hub.isStreaming ? "Vorschau läuft" : "Keine Vorschau – im Hauptbildschirm „Start session“ und dann die Vorschau starten",
        systemImage: hub.isStreaming ? "eyeglasses" : "eyeglasses.slash"
      )
      .foregroundStyle(hub.isStreaming ? .green : .secondary)
      if let since = hub.streamingSince {
        TimelineView(.periodic(from: .now, by: 1)) { context in
          Text("Läuft seit \(Int(context.date.timeIntervalSince(since)) / 60) min \(Int(context.date.timeIntervalSince(since)) % 60) s")
            .monospacedDigit()
        }
      }
    }
  }

  private var whoIsThat: some View {
    Section("Test 1 · „Wer ist das?“") {
      Button {
        hub.whoIsThat()
      } label: {
        Label("Wer ist das? (Foto von der Brille)", systemImage: "person.crop.square.badge.camera")
      }
      .disabled(hub.busy != nil)
      VStack(alignment: .leading) {
        Text("Erkennungs-Schwelle: \(hub.matchThreshold, specifier: "%.2f") (kleiner = strenger)")
          .font(.footnote)
        Slider(value: $hub.matchThreshold, in: 0.2...1.5, step: 0.05)
      }
      if let photo = hub.lastPhoto {
        Image(uiImage: photo)
          .resizable()
          .scaledToFit()
          .frame(maxHeight: 220)
          .clipShape(RoundedRectangle(cornerRadius: 12))
      }
      ForEach(hub.lastMatches, id: \.id) { m in
        HStack {
          Text(m.name)
          Spacer()
          Text(String(format: "%.2f", m.distance)).monospacedDigit().foregroundStyle(.secondary)
        }
      }
    }
  }

  private var askMemind: some View {
    Section("Test 2 · Frag Memind (Mikrofon der Brille)") {
      Button {
        hub.toggleListening()
      } label: {
        Label(hub.listening ? "Stopp und fragen" : "Zuhören", systemImage: hub.listening ? "stop.circle.fill" : "mic.circle.fill")
      }
      .disabled(hub.busy != nil && !hub.listening)
      if !hub.transcript.isEmpty {
        Text("„\(hub.transcript)“").italic()
      }
      HStack {
        TextField("oder Frage tippen, z. B. Wer ist Julia", text: $typedQuestion)
        Button("Fragen") {
          hub.ask(typedQuestion)
          typedQuestion = ""
        }
        .disabled(typedQuestion.trimmingCharacters(in: .whitespaces).count < 2 || hub.busy != nil)
      }
      if let answer = hub.lastAnswer, let step = answer.steps.last {
        VStack(alignment: .leading, spacing: 4) {
          Text(step.text).font(.body.weight(.semibold))
          Text("Hinweis \(answer.level) von \(answer.maxLevel) · \(answer.clonedVoice == true ? "eigene Stimme" : "Gerätestimme")")
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        if answer.level < answer.maxLevel, answer.status == "open" {
          Button("Nächster Hinweis") { hub.nextHint() }
            .disabled(hub.busy != nil)
        }
      }
    }
  }

  private var sound: some View {
    Section("Test 3 · Ton in der Brille") {
      Button {
        hub.soundTest()
      } label: {
        Label("Testsatz abspielen", systemImage: "speaker.wave.2.fill")
      }
    }
  }

  private var logSection: some View {
    Section("Test 4 · Protokoll (Zeiten, Akku, Fehler)") {
      ShareLink(item: hub.logText) {
        Label("Protokoll teilen", systemImage: "square.and.arrow.up")
      }
      ForEach(hub.log) { entry in
        VStack(alignment: .leading, spacing: 2) {
          Text(entry.time, format: .dateTime.hour().minute().second())
            .font(.caption2)
            .foregroundStyle(.secondary)
          Text(entry.text).font(.footnote)
        }
      }
    }
  }
}
