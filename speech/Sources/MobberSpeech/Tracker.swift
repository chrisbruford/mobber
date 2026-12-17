import FluidAudio
import Foundation

final class Tracker {
    private let config = Nemotron3Config.fast32
    private let models: Nemotron3Models
    private let updater: Nemotron3StateUpdater
    private var state = Nemotron3StreamingState(config: .fast32)
    private var pending: [Float] = []
    private let mel = AudioMelSpectrogram()
    private var introductions: [String: Int] = [:]
    private var anonymous: [Int: String] = [:]

    init(directory: URL) async throws {
        models = try await Nemotron3Models.load(config: config, directory: directory)
        updater = Nemotron3StateUpdater(config: config, silenceEmbedding: models.silenceEmbedding)
    }

    init(sharing tracker: Tracker) {
        models = tracker.models
        updater = Nemotron3StateUpdater(config: config, silenceEmbedding: models.silenceEmbedding)
    }

    func reset() {
        state = Nemotron3StreamingState(config: config)
        pending.removeAll()
        introductions.removeAll()
        anonymous.removeAll()
    }

    private func activity(_ audio: [Float]) throws -> Activity {
        let frames = audio.count / mel.hopLength
        let offset = pending.count / config.melFeatures
        let features = pending + Array(mel.computeFlatTransposed(audio: audio).mel.prefix(frames * config.melFeatures))
        var loader = Nemotron3FeatureLoader(config: config, featSeq: features,
            featLength: offset + frames, featSeqLength: offset + frames)
        var scores: [Float] = []
        var current = state
        var next = state
        var committed = 0
        while let chunk = loader.next() {
            let result = try autoreleasepool {
                let out = try models.run(chunk: chunk.features, chunkLength: chunk.length, state: current, config: config)
                let sub = config.subsamplingFactor
                return try updater.update(state: &current, chunkEmbeddings: out.chunkEmbeddings,
                    chunkEncLength: out.chunkLength, predictions: out.predictions,
                    highResPredictions: out.highResPredictions, lc: 0, rc: (chunk.rightOffset + sub - 1) / sub)
            }
            let core = config.chunkLen * config.subsamplingFactor
            scores += result.probabilities.prefix(core * config.numSpeakers)
            // Score the tail immediately, but only advance history through chunks with full lookahead.
            if chunk.length == config.chunkMelFrames {
                committed += result.frameCount
                next = current
            }
        }
        let start = offset * config.numSpeakers
        let clip = Array(scores.dropFirst(start).prefix(frames * config.numSpeakers))
        let activity = Activity(scores: clip, frames: clip.count / config.numSpeakers, channels: config.numSpeakers)
        state = next
        pending = Array(features.dropFirst(committed * config.melFeatures))
        return activity
    }

    func introduce(_ id: String, audio: [Float]) throws -> Bool {
        let previous = (state, pending)
        let activity = try activity(audio)
        guard let track = activity.dominant(0..<activity.frames) else {
            (state, pending) = previous
            return false
        }
        introductions[id] = track
        anonymous = anonymous.filter { $0.key != track && $0.value != id }
        return true
    }

    func attribute(_ transcript: Transcript, audio: [Float],
                   confirmSolo: (String) async throws -> Bool) async throws -> Response {
        let activity = try activity(audio)
        var ids: [Int: String] = [:]
        let tracks = activity.activeFrames()
        // A pitch change can split one enrolled voice. Verify before issuing a new number.
        let named = introductions.filter { tracks[$0.value] != nil }
        if tracks.count > 1, named.count == 1, let id = named.keys.first,
           tracks.keys.allSatisfy({ anonymous[$0] == nil }), (try? await confirmSolo(id)) == true {
            return transcript.attribute(sole: id) { _ in nil }
        }
        for (track, count) in tracks {
            let known = introductions.keys.filter { introductions[$0] == track }
            if known.count == 1 {
                ids[track] = known.first
            } else if known.isEmpty {
                if anonymous[track] == nil && count >= (introductions.isEmpty ? 120 : 300) {
                    anonymous[track] = UUID().uuidString
                }
                ids[track] = anonymous[track]
            }
        }
        let sole = tracks.count == 1 ? tracks.keys.first.flatMap { ids[$0] } : nil
        return transcript.attribute(sole: sole) { word in
            let start = Int((word.start * 100).rounded())
            let end = max(start + 1, Int((word.end * 100).rounded()))
            return activity.dominant(start..<end).flatMap { ids[$0] }
        }
    }
}

// Nemotron emits one interleaved probability per channel every 10 ms.
private struct Activity {
    let scores: [Float]
    let frames: Int
    let channels: Int

    func activeFrames() -> [Int: Int] {
        var counts: [Int: Int] = [:]
        for i in 0..<(frames * channels) where scores[i] >= 0.5 {
            counts[i % channels, default: 0] += 1
        }
        return counts
    }

    func dominant(_ range: Range<Int>) -> Int? {
        var sums = [Float](repeating: 0, count: channels)
        var peak: Float = 0
        for frame in range.clamped(to: 0..<frames) {
            for channel in 0..<channels {
                let score = scores[frame * channels + channel]
                sums[channel] += score
                peak = max(peak, score)
            }
        }
        return peak >= 0.5 ? sums.indices.max { sums[$0] < sums[$1] } : nil
    }
}
