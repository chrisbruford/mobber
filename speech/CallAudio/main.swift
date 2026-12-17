import Foundation

if #available(macOS 14.2, *) {
    do { try capture(systemAudioTap()) }
    catch { fputs("Could not capture system audio. Check the host app’s system audio recording permission. \(error)\n", stderr) }
} else {
    fputs("System audio requires macOS 14.2 or later.\n", stderr)
}
