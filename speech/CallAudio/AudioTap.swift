import AVFoundation
import CoreAudio

func check(_ status: OSStatus) throws {
    if status != noErr { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
}

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal,
                               mElement: kAudioObjectPropertyElementMain)
}

@available(macOS 14.2, *)
func systemAudioTap() -> CATapDescription {
    let description = CATapDescription(monoGlobalTapButExcludeProcesses: [])
    description.name = "Mobber system audio"
    description.isPrivate = true
    description.muteBehavior = .unmuted
    return description
}

@available(macOS 14.2, *)
func capture(_ description: CATapDescription) throws {
    signal(SIGPIPE, SIG_IGN)
    var tap: AudioObjectID = 0
    try check(AudioHardwareCreateProcessTap(description, &tap))
    defer { AudioHardwareDestroyProcessTap(tap) }

    var format = AudioStreamBasicDescription()
    var key = address(kAudioTapPropertyFormat)
    var size = UInt32(MemoryLayout.size(ofValue: format))
    try check(AudioObjectGetPropertyData(tap, &key, 0, nil, &size, &format))
    guard let input = AVAudioFormat(streamDescription: &format), input.channelCount == 1,
          input.commonFormat == .pcmFormatFloat32,
          let output = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1),
          let converter = AVAudioConverter(from: input, to: output) else {
        fputs("Unsupported system audio format. Check the Mac’s output device.\n", stderr)
        return
    }
    let properties: [String: Any] = [
        kAudioAggregateDeviceNameKey: "Mobber system audio",
        kAudioAggregateDeviceUIDKey: UUID().uuidString,
        kAudioAggregateDeviceIsPrivateKey: true,
        // Start the clock even while everyone on the call is silent.
        kAudioAggregateDeviceTapAutoStartKey: false,
        kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: description.uuid.uuidString,
                                          kAudioSubTapDriftCompensationKey: true]]
    ]
    var device: AudioObjectID = 0
    try check(AudioHardwareCreateAggregateDevice(properties as CFDictionary, &device))
    defer { AudioHardwareDestroyAggregateDevice(device) }

    var proc: AudioDeviceIOProcID?
    let queue = DispatchQueue(label: "mobber.system-audio")
    let stopped = DispatchSemaphore(value: 0)
    let slots = DispatchSemaphore(value: 64)
    try check(AudioDeviceCreateIOProcIDWithBlock(&proc, device, nil) { _, buffers, _, _, _ in
        let buffer = buffers.pointee.mBuffers
        guard let data = buffer.mData, buffer.mDataByteSize > 0 else { return }
        guard buffers.pointee.mNumberBuffers == 1, buffer.mNumberChannels == 1,
              slots.wait(timeout: .now()) == .success else { stopped.signal(); return }
        // Core Audio owns the memory only until this callback returns.
        let copy = Data(bytes: data, count: Int(buffer.mDataByteSize))
        queue.async {
            defer { slots.signal() }
            let count = AVAudioFrameCount(copy.count / 4)
            let capacity = AVAudioFrameCount(ceil(Double(count) * 16000 / input.sampleRate)) + 32
            guard let src = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: count),
                  let dst = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: capacity) else {
                stopped.signal(); return
            }
            src.frameLength = count
            copy.copyBytes(to: UnsafeMutableRawBufferPointer(start: src.floatChannelData![0], count: copy.count))
            var supplied = false
            let status = converter.convert(to: dst, error: nil) { _, flag in
                if supplied { flag.pointee = .noDataNow; return nil }
                supplied = true
                flag.pointee = .haveData
                return src
            }
            guard status != .error else { stopped.signal(); return }
            let bytes = Int(dst.frameLength) * 4
            if bytes > 0 && write(STDOUT_FILENO, dst.floatChannelData![0], bytes) != bytes { stopped.signal() }
        }
    })
    guard let proc else { return }
    defer { AudioDeviceDestroyIOProcID(device, proc) }
    try check(AudioDeviceStart(device, proc))
    defer { AudioDeviceStop(device, proc) }
    // Closing the server pipe releases the tap even if the server itself exits.
    FileHandle.standardInput.readabilityHandler = { _ in stopped.signal() }
    defer { FileHandle.standardInput.readabilityHandler = nil }
    stopped.wait()
}
