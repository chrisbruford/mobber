import Foundation
import WhisperKit
import SpeakerKit

struct Turn: Encodable {
    let speaker: String?
    let start: Float
    var text: String
}

struct Response: Encodable {
    var turns: [Turn] = []
    var introduced: String?
    var error: String?
    var warning: String?
    var engine: String?
    var residentBytes: UInt64?
}

func reply(_ response: Response) throws {
    let data = try JSONEncoder().encode(response)
    FileHandle.standardOutput.write(data + Data([10]))
}

private func diarize(_ audio: [Float], using diarizer: SpeakerKit) async throws -> DiarizationResult {
    // Varying amounts of zero padding shift the same voice's embedding across clips.
    let windowSize = 30 * 16000
    var window = audio
    while window.count < windowSize {
        window.append(contentsOf: audio.prefix(windowSize - window.count))
    }
    return try await diarizer.diarize(audioArray: window)
}

private func analyze(_ audio: [Float], using diarizer: SpeakerKit) async throws -> DiarizationResult {
    let result = try await diarize(audio, using: diarizer)
    let length = Float(audio.count) / 16000
    let segments = result.segments.prefix { $0.startTime < length }
    let speech = segments.reduce(Float(0)) { $0 + min(length, $1.endTime) - $1.startTime }
    guard speech > 0, speech < length * 0.6 else { return result }

    // Long pauses distort short voice samples. Refine only the voice vectors, keeping the original clock.
    var vectors = result.speakerCentroidEmbeddings
    for (speaker, parts) in Dictionary(grouping: segments, by: \.speaker) {
        guard let id = speaker.speakerId else { continue }
        let voiced = parts.flatMap { part in
            audio[Int(part.startTime * 16000)..<min(audio.count, Int(part.endTime * 16000))]
        }
        guard voiced.count >= 4000, let clean = try? await diarize(voiced, using: diarizer),
              clean.speakerCentroidEmbeddings.count == 1, let vector = clean.speakerCentroidEmbeddings.values.first
        else { continue }
        vectors[id] = vector
    }
    return DiarizationResult(speakerCount: result.speakerCount, totalFrames: result.totalFrames,
        frameRate: result.frameRate, segments: result.segments, speakerCentroidEmbeddings: vectors)
}

func run() async throws {
    let setup = CommandLine.arguments.contains("--setup")
    let base = URL.documentsDirectory.appending(path: "huggingface/models/argmaxinc")
    let override = ProcessInfo.processInfo.environment["MOBBER_WHISPER_MODEL"]
    let variant = override ?? "small.en"
    guard ["small.en", "medium.en"].contains(variant) else {
        FileHandle.standardError.write(Data("MOBBER_WHISPER_MODEL must be small.en or medium.en.\n".utf8))
        exit(1)
    }
    var cohere: Cohere?
    var tracker: Tracker?
    if override == nil {
        let root = URL(fileURLWithPath: ".mobber/models", isDirectory: true)
        do {
            let primary = try await Cohere(directory: root.appending(path: "cohere"))
            tracker = try await Tracker(directory: root.appending(path: "nemotron"))
            cohere = primary
        } catch {
            if setup { throw error }
            FileHandle.standardError.write(Data("Using Whisper and SpeakerKit. Run pnpm speech. \(error)\n".utf8))
        }
    }
    var whisper: WhisperKit?
    func loadWhisper() async throws -> WhisperKit {
        if let whisper { return whisper }
        let model = "openai_whisper-\(variant)"
        let loaded = try await WhisperKit(WhisperKitConfig(
            model: model, modelFolder: setup ? nil : base.appending(path: "whisperkit-coreml/\(model)").path,
            verbose: false, load: true, download: setup))
        whisper = loaded
        return loaded
    }
    if setup || cohere == nil { _ = try await loadWhisper() }
    let diarizer = try await SpeakerKit(PyannoteConfig(
        modelFolder: setup ? nil : base.appending(path: "speakerkit-coreml").path,
        download: setup, load: true, verbose: false))
    if setup {
        if cohere != nil { print("Cohere Transcribe 2 2B and Nemotron 3 fast32 are ready.") }
        print("WhisperKit \(variant) and SpeakerKit are ready.")
        return
    }

    let roomTracker = tracker
    let callTracker = tracker.map { Tracker(sharing: $0) }
    var profiles: [Bool: Voices] = [:]
    var session = ""
    while let line = readLine() {
        let fields = line.split(separator: " ", maxSplits: 2)
        let intro = fields.count == 3 ? String(fields[1]) : nil
        guard fields.count >= 2, intro == nil || UUID(uuidString: fields[1].description) != nil,
              let data = Data(base64Encoded: String(fields.last!)), data.count % 4 == 0 else {
            try reply(Response(error: "Invalid audio."))
            continue
        }
        let call = fields[0].hasSuffix(":call")
        let id = String(fields[0].dropLast(call ? 5 : 0))
        if id != session {
            roomTracker?.reset()
            callTracker?.reset()
            profiles.removeAll()
            session = id
        }
        let tracker = call ? callTracker : roomTracker
        var voices = profiles[call] ?? Voices()
        defer { profiles[call] = voices }
        let audio = data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        guard audio.count >= 4000, audio.allSatisfy({ $0.isFinite && abs($0) <= 2 }),
              audio.contains(where: { abs($0) > 0.003 }) else {
            try reply(Response(error: intro == nil ? nil : "No voice detected. Check the selected audio source and try again."))
            continue
        }
        let length = Float(audio.count) / 16000
        if let intro {
            do {
                let labels = try await analyze(audio, using: diarizer)
                var candidate = voices
                let result = candidate.introduce(intro, labels, length: length)
                if result.introduced != nil {
                    if let tracker, try !tracker.introduce(intro, audio: audio) {
                        try reply(Response(error: "No clear voice detected. Please try again."))
                        continue
                    }
                    voices = candidate
                }
                try reply(result)
            } catch {
                try reply(Response(error: "Could not identify a voice. Please try again."))
            }
            continue
        }
        do {
            let transcript: Transcript
            var engine: String
            if let cohere, let decoded = try? await cohere.transcribe(audio) {
                transcript = decoded
                engine = "Cohere 2B"
            } else {
                transcript = try await transcribeWhisper(audio, using: loadWhisper())
                engine = "Whisper"
            }
            var result: Response
            do {
                if let tracker {
                    result = try await tracker.attribute(transcript, audio: audio) { name in
                        let labels = try await analyze(audio, using: diarizer)
                        var check = voices
                        let ids = check.match(labels, length: length)
                        let segments = labels.segments.prefix { $0.startTime < length }
                        return !segments.isEmpty && segments.allSatisfy {
                            $0.speaker.speakerId.flatMap { ids[$0] } == name
                        }
                    }
                    engine += " + Nemotron"
                } else {
                    let labels = try await analyze(audio, using: diarizer)
                    let ids = voices.match(labels, length: length)
                    let segments = labels.segments.filter { $0.startTime < length }
                    let cluster = segments.first?.speaker.speakerId
                    let sole = segments.allSatisfy { $0.speaker.speakerId == cluster } ? cluster.flatMap { ids[$0] } : nil
                    result = transcript.attribute(sole: sole) { word in
                        let middle = (word.start + word.end) / 2
                        let closest = segments.min {
                            max($0.startTime - middle, middle - $0.endTime) <
                            max($1.startTime - middle, middle - $1.endTime)
                        }
                        return closest?.speaker.speakerId.flatMap { ids[$0] }
                    }
                    engine += " + SpeakerKit"
                }
            } catch {
                result = Response(turns: transcript.original, warning: "Speaker detection failed for this clip.")
            }
            result.engine = engine
            var task = proc_taskinfo()
            let size = Int32(MemoryLayout.size(ofValue: task))
            if proc_pidinfo(getpid(), PROC_PIDTASKINFO, 0, &task, size) == size {
                result.residentBytes = task.pti_resident_size
            }
            try reply(result)
        } catch {
            try reply(Response(error: "Could not transcribe this clip."))
        }
    }
}

do { try await run() } catch {
    FileHandle.standardError.write(Data("Speech startup failed. Run pnpm speech. \(error)\n".utf8))
    exit(1)
}
