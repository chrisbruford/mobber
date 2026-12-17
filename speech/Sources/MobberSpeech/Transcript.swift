import Foundation
import FluidAudio
import WhisperKit

struct Word {
    let text: String
    let start, end: Float
}

struct Transcript {
    let original: [Turn]
    let words: [Word]

    // Keep the decoded text intact even if the aligner missed part of it.
    func attribute(sole: String?, speaker: (Word) -> String?) -> Response {
        guard let first = original.first else { return Response() }
        let text = original.map(\.text).joined(separator: " ")
        if let sole {
            return Response(turns: [Turn(speaker: sole, start: first.start, text: text)])
        }
        guard words.map(\.text).joined().filter({ !$0.isWhitespace }) == text.filter({ !$0.isWhitespace }) else {
            return Response(turns: original, warning: "Incomplete word timings. Kept the original transcript.")
        }
        var turns: [Turn] = []
        for word in words {
            let id = speaker(word)
            if !turns.isEmpty && turns.last?.speaker == id {
                turns[turns.count - 1].text += word.text
            } else {
                turns.append(Turn(speaker: id, start: word.start, text: word.text.trimmingCharacters(in: .whitespaces)))
            }
        }
        return Response(turns: turns)
    }
}

struct Cohere {
    private let pipeline = CoherePipeline()
    private let models: CoherePipeline.LoadedModels

    init(directory: URL) async throws {
        models = try await CoherePipeline.loadModels(encoderDir: directory, decoderDir: directory,
            vocabDir: directory, model: .transcribe2, wordTimestamps: true)
    }

    func transcribe(_ audio: [Float]) async throws -> Transcript? {
        let result = try await pipeline.transcribe(audio: audio, models: models, language: .english,
                                                   transcriptMode: .verbatim)
        guard result.cappedWindows == 0 else { return nil }
        let words = (result.wordTimings ?? []).map {
            Word(text: " " + $0.word, start: Float($0.startTime), end: Float($0.endTime))
        }
        let text = result.text.trimmingCharacters(in: .whitespacesAndNewlines)
        return Transcript(original: text.isEmpty ? [] : [Turn(speaker: nil, start: words.first?.start ?? 0, text: text)],
                          words: words)
    }
}

func transcribeWhisper(_ audio: [Float], using whisper: WhisperKit) async throws -> Transcript {
    let options = DecodingOptions(temperatureFallbackCount: 1, skipSpecialTokens: true, wordTimestamps: true)
    let segments = try await whisper.transcribe(audioArray: audio, decodeOptions: options).flatMap(\.segments)
    let original = segments.map {
        Turn(speaker: nil, start: $0.start, text: $0.text.trimmingCharacters(in: .whitespacesAndNewlines))
    }.filter { !$0.text.isEmpty }
    let words = segments.flatMap { $0.words ?? [] }.map { Word(text: $0.word, start: $0.start, end: $0.end) }
    return Transcript(original: original, words: words)
}
