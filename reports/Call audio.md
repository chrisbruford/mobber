# System audio proof of concept

Tested on an Apple silicon Mac on 17 December 2026. The goal is one local transcript of an engineering discussion, even when a remote person interrupts someone in the room.

## What worked

- **System audio configuration.** The helper requests a private, unmuted mono mix of all playback with no process exclusions. The hardware check inspects this configuration, then opens a separate tap limited to two generated players so unrelated Mac audio stays private. Both the 440 Hz and 997 Hz tones measured about 0.015 in amplitude over the test interval. The helper streamed 9.00 seconds at 16 kHz and stopped when the control pipe closed. Cohere recovered the sentence about replaying the original billing event for 30 days.
- **Overlapping speakers.** In an earlier run with the process-specific prototype, Chromium received a synthetic microphone track and the native helper streamed a synthetic caller. The operator paused after 8.51 seconds. The transcript showed the caller’s question about a disconnected customer at 1.19 seconds, followed by the room’s proposal to keep the original event at 1.83 seconds. The sentences overlapped. Both appeared once, with different speaker IDs. A second player’s simultaneous weather forecast was absent.
- **Introductions.** The local HTTP speech route matched Samantha on the microphone track and Daniel through a 24 kbps Opus round trip on the call track. Separate tests gave the same synthetic voice different names on the two tracks. Both Cohere with Nemotron and Whisper with SpeakerKit retained the correct name per track, then cleared the history for a new session.
- **Conversion.** Offline 44.1 and 48 kHz samples passed through the helper’s converter. Each 3.60 second sample produced the expected sentence at 16 kHz.

## Limits

Live system-wide recording still needs validation in a consented call. A single playback track can include Slack Huddles, Teams, browser audio, music and notifications. Closing a call or changing apps leaves capture running until the operator pauses or closes Mobber.

A replay injected a second copy of the caller directly into the microphone track, delayed by 150 ms at 15% amplitude. The transcript repeated the question and attributed the second copy to another speaker. This bypassed browser echo cancellation, so it cannot establish whether real speakerphone playback will leak through. The combined mode requests browser echo cancellation and applies no further suppression.

## Repeat the checks

After [setup](../README.md#3-enable-live-transcription), run `pnpm test:call` to check the production settings and stream a mix of two synthetic sources. Run `pnpm test:design` for the browser workflow with simulated inputs and `pnpm test:speech` for speaker history with generated voices. The combined browser and native replay above was a separate local experiment. Use [the system audio rehearsal](../README.md#system-audio-on-macos-experimental) before relying on a meeting transcript.
