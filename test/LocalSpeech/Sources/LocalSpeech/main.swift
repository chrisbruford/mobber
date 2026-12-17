import Foundation
import FluidAudio
import SpeakerKit
import WhisperKit

let cache = URL(fileURLWithPath: ".mobber", isDirectory: true)
let root = cache.appendingPathComponent("benchmark/trials")
let mode = CommandLine.arguments[1]
let groups = Set(CommandLine.arguments.dropFirst(2))
let clips = try String(contentsOf: root.appendingPathComponent("index.tsv"), encoding: .utf8)
    .split(separator: "\n").map { $0.components(separatedBy: "\t") }.filter { groups.contains($0[0]) }

func samples(_ name: String) throws -> [Float] {
    let bytes = try Data(contentsOf: root.appendingPathComponent(name + ".f32"))
    return bytes.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
}

func track() async throws {
    let config = Nemotron3Config.fast32
    let models = try await Nemotron3Models.load(config: config, directory: cache.appendingPathComponent("models/nemotron"))
    for group in groups.sorted() {
        let tracker = Nemotron3Diarizer(config: config, models: models)
        var scores: [Float] = []
        var elapsed = 0.0
        var frames = 0
        for row in clips where row[0] == group {
            let data = try samples(row[1])
            frames += data.count
            let start = ProcessInfo.processInfo.systemUptime
            tracker.appendAudio(data)
            for chunk in try tracker.processBufferedAudio() { scores += chunk.probabilities }
            elapsed += ProcessInfo.processInfo.systemUptime - start
        }
        let start = ProcessInfo.processInfo.systemUptime
        for chunk in try tracker.finishStream() { scores += chunk.probabilities }
        elapsed += ProcessInfo.processInfo.systemUptime - start
        guard frames > 0, abs(scores.count / 8 - frames / 160) <= 10,
              scores.allSatisfy({ $0.isFinite && $0 >= 0 && $0 <= 1 }) else {
            throw NSError(domain: "Unexpected frame count or probabilities: \(scores.count/8) for \(frames/160)", code: 1)
        }
        try scores.withUnsafeBytes { try Data($0).write(to: root.appendingPathComponent(group + ".prob")) }
        print(group, frames/16000, "seconds audio,", scores.count / 8, "frames in", elapsed, "seconds")
    }
}

struct TimedWord: Codable {
    let text: String
    let start, end: Double
}
struct Span: Codable {
    let id: String?
    let start, end: Float
}
struct Result: Codable {
    var clip: String
    var text = ""
    var words: [TimedWord] = []
    var spans: [Span] = []
    var issue: String?
    var seconds = 0.0
    var asr = 0.0
}

func bench() async throws {
    let base = URL.documentsDirectory.appending(path: "huggingface/models/argmaxinc")
    let decode: ([Float]) async throws -> (String, [TimedWord], String?)
    switch mode {
    case "small":
        let whisper = try await WhisperKit(WhisperKitConfig(
            model: "openai_whisper-small.en", modelFolder: base.appending(path: "whisperkit-coreml/openai_whisper-small.en").path,
            verbose: false, load: true, download: false))
        let options = DecodingOptions(temperatureFallbackCount: 1, skipSpecialTokens: true, wordTimestamps: true)
        decode = { data in
            let segments = try await whisper.transcribe(audioArray: data, decodeOptions: options).flatMap(\.segments)
            let words = segments.flatMap { $0.words ?? [] }.map {
                TimedWord(text: $0.word, start: Double($0.start), end: Double($0.end))
            }
            return (segments.map { $0.text.trimmingCharacters(in: .whitespacesAndNewlines) }.joined(separator: " "), words, nil)
        }
    case "nano", "cohere":
        let dir = cache.appendingPathComponent("models/" + mode)
        let models = try await CoherePipeline.loadModels(encoderDir: dir, decoderDir: dir, vocabDir: dir,
            model: mode == "nano" ? .transcribe2Nano : .transcribe2, wordTimestamps: true)
        let pipeline = CoherePipeline()
        decode = { data in
            let r = try await pipeline.transcribe(audio: data, models: models, language: .english, transcriptMode: .verbatim)
            let words = (r.wordTimings ?? []).map { TimedWord(text: $0.word, start: $0.startTime, end: $0.endTime) }
            return (r.text, words, r.cappedWindows > 0 ? "token limit" : r.alignmentError)
        }
    case "ultra", "glossary":
        let models = try AsrModels.loadLocal(from: cache.appendingPathComponent("models/ultra"), version: .ultra)
        let manager = AsrManager(config: .default, models: models)
        if mode == "glossary" {
            let terms = try String(contentsOfFile: "test/LocalSpeech/terms.txt", encoding: .utf8).split(separator: "\n")
            await manager.setCustomVocabulary(terms.map { CustomVocabularyTerm(text: String($0)) })
        }
        decode = { data in
            var state = try TdtDecoderState(decoderLayers: 2)
            let r = try await manager.transcribe(data, decoderState: &state)
            let words = buildWordTimings(from: r.tokenTimings ?? []).map {
                TimedWord(text: $0.word, start: $0.startTime, end: $0.endTime)
            }
            return (r.text, words, nil)
        }
    default: fatalError("Unknown model")
    }
    print("Loaded", mode); fflush(stdout)
    let diarizer = try await SpeakerKit(PyannoteConfig(
        modelFolder: base.appending(path: "speakerkit-coreml").path, download: false, load: true, verbose: false))
    print("Loaded SpeakerKit"); fflush(stdout)
    var voices = Voices()
    var session = ""
    var failures = 0
    guard !clips.isEmpty else { fatalError("No clips selected") }
    for (i, row) in ([["warmup", "design-000"]] + clips).enumerated() {
        let data = try samples(row[1])
        if i == 1 || row[0] != session { voices = Voices(); session = row[0] }
        var r = Result(clip: row[1])
        let start = ProcessInfo.processInfo.systemUptime
        if data.count >= 4000 && data.contains(where: { abs($0) > 0.003 }) {
            if row.count < 3 {
                do {
                    (r.text, r.words, r.issue) = try await decode(data)
                } catch {
                    // Keep failed clips in the denominator, as empty output.
                    failures += 1
                    guard i > 0, failures <= 5 else { throw error }
                    r.issue = "decode failed: \(error)"
                    print(row[1], error)
                }
                r.asr = ProcessInfo.processInfo.systemUptime - start
            }
            if !r.text.isEmpty || row.count == 3 {
                let labels = try await analyze(data, using: diarizer)
                let length = Float(data.count) / 16000
                if row.count == 3 {
                    let response = voices.introduce(row[2], labels, length: length)
                    guard response.introduced == row[2] else { fatalError(response.error ?? "Invalid introduction") }
                } else {
                    let ids = voices.match(labels, length: length)
                    r.spans = labels.segments.filter { $0.startTime < length }.map {
                        Span(id: $0.speaker.speakerId.flatMap { ids[$0] }, start: $0.startTime, end: min(length, $0.endTime))
                    }
                }
            }
        }
        r.seconds = ProcessInfo.processInfo.systemUptime - start
        if i > 0 {
            try JSONEncoder().encode(r).write(to: root.appendingPathComponent(row[1] + "." + mode + ".json"))
        }
        if i % 25 == 0 { print(mode, i, "/", clips.count, row[1]); fflush(stdout) }
    }
}
do {
    if mode == "nemotron" { try await track() } else { try await bench() }
} catch {
    FileHandle.standardError.write(Data("Failed \(mode): \(error)\n".utf8))
    exit(1)
}
