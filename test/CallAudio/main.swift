import CoreAudio
import Foundation

if #available(macOS 14.2, *) {
    // Inspect the real configuration without opening a global tap on the developer's Mac.
    let settings = systemAudioTap()
    precondition(settings.isExclusive && settings.processes.isEmpty)
    precondition(settings.isMono && settings.isMixdown && settings.isPrivate && settings.muteBehavior == .unmuted)

    let players = try CommandLine.arguments.dropFirst().map { argument -> AudioObjectID in
        var pid = pid_t(argument)!
        var path = [CChar](repeating: 0, count: 4096)
        precondition(proc_pidpath(pid, &path, UInt32(path.count)) > 0 && String(cString: path) == "/usr/bin/afplay")
        var key = address(kAudioHardwarePropertyTranslatePIDToProcessObject)
        var id: AudioObjectID = 0
        var size = UInt32(MemoryLayout.size(ofValue: id))
        try check(AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &key,
                                            UInt32(MemoryLayout.size(ofValue: pid)), &pid, &size, &id))
        precondition(id != kAudioObjectUnknown)
        return id
    }
    precondition(Set(players).count == 2)
    let tap = CATapDescription(monoMixdownOfProcesses: players)
    tap.isPrivate = true
    tap.muteBehavior = .unmuted
    try capture(tap)
} else {
    fatalError("System audio requires macOS 14.2 or later.")
}
