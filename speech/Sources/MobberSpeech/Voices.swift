import Foundation
import SpeakerKit

private func unit(_ vector: [Float]) -> [Float] {
    let norm = sqrt(vector.reduce(Float(0)) { $0 + $1 * $1 })
    return norm > 0 && norm.isFinite ? vector.map { $0 / norm } : []
}

private struct Sample {
    let cluster: Int
    let voice: [Float]
    let seconds: Float
}

// SpeakerKit cluster numbers are local to a clip. Keep voice vectors in this worker only.
struct Voices {
    private var introductions: [String: [Float]] = [:]
    private var anonymous: [String: [Float]] = [:]

    private func samples(_ result: DiarizationResult, length: Float) -> [Sample] {
        result.speakerCentroidEmbeddings.compactMap { cluster, vector in
            // Count only real speech, excluding the repeated audio used for short clips.
            let seconds = result.segments.filter { $0.speaker.speakerId == cluster }
                .reduce(Float(0)) { $0 + max(0, min(length, $1.endTime) - $1.startTime) }
            let voice = unit(vector)
            guard seconds > 0, !voice.isEmpty else { return nil }
            return Sample(cluster: cluster, voice: voice, seconds: seconds)
        }.sorted { $0.seconds > $1.seconds }
    }

    mutating func introduce(_ id: String, _ result: DiarizationResult, length: Float) -> Response {
        let heard = samples(result, length: length)
        guard let main = heard.first, main.seconds >= 3 else {
            return Response(error: "Too little speech. Speak naturally for at least five seconds.")
        }
        guard !heard.dropFirst().contains(where: { $0.seconds >= 0.5 }) else {
            return Response(error: "More than one voice detected. Try again with one person speaking.")
        }
        introductions[id] = main.voice
        anonymous.removeValue(forKey: id)
        return Response(introduced: id)
    }

    private func ranked(_ vector: [Float], in profiles: [String: [Float]]) -> [(id: String, score: Float)] {
        profiles.map { id, known in
            (id, zip(known, vector).reduce(Float(0)) { $0 + $1.0 * $1.1 })
        }.sorted { $0.1 > $1.1 }
    }

    private func surroundingCluster(_ cluster: Int, in result: DiarizationResult, length: Float) -> Int? {
        let segments = result.segments.prefix { $0.startTime < length }
        let matches = segments.indices.filter { segments[$0].speaker.speakerId == cluster }
        guard matches.count == 1, let i = matches.first, i > 0, i + 1 < segments.endIndex else { return nil }
        let before = segments[i - 1], fragment = segments[i], after = segments[i + 1]
        guard before.endFrame == fragment.startFrame, fragment.endFrame == after.startFrame,
              before.speaker == after.speaker else { return nil }
        return before.speaker.speakerId
    }

    mutating func match(_ result: DiarizationResult, length: Float) -> [Int: String] {
        var ids: [Int: String] = [:]
        let previous = Set(anonymous.keys)
        for sample in samples(result, length: length) {
            // Never drift a named reference towards a guessed match. Leave close calls unnamed.
            let named = ranked(sample.voice, in: introductions)
            let runnerUp = named.dropFirst().first?.score ?? 0
            if let best = named.first, best.score >= 0.60 {
                if best.score - runnerUp >= 0.07 {
                    ids[sample.cluster] = best.id
                }
                continue
            }
            let guesses = ranked(sample.voice, in: anonymous)
            if let best = guesses.first {
                let gap = best.score - (guesses.dropFirst().first?.score ?? 0)
                // A clear lead among existing voices can survive a change of clip length.
                let clear = best.score >= 0.48 && gap >= 0.20 && sample.seconds >= 3
                let matches = previous.contains(best.id) ? best.score >= 0.58 || clear : best.score >= 0.80
                if matches {
                    ids[sample.cluster] = best.id
                    if best.score >= 0.58, sample.seconds >= 2, let old = anonymous[best.id] {
                        anonymous[best.id] = unit(zip(old, sample.voice).map { 0.8 * $0 + 0.2 * $1 })
                    }
                    continue
                }
            }
            // A change in pitch can briefly split continuous speech. Never override a recognised voice.
            if sample.seconds < 2, let best = named.first, best.score >= 0.30, best.score - runnerUp >= 0.07,
               let neighbor = surroundingCluster(sample.cluster, in: result, length: length), ids[neighbor] == best.id {
                ids[sample.cluster] = best.id
            } else if sample.seconds >= (introductions.isEmpty ? 1.2 : 3) {
                let key = UUID().uuidString
                anonymous[key] = sample.voice
                ids[sample.cluster] = key
            }
        }
        return ids
    }
}
