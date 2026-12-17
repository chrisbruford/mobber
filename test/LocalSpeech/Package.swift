// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "LocalSpeech",
    platforms: [.macOS(.v14)],
    dependencies: [
        .package(url: "https://github.com/FluidInference/FluidAudio.git", exact: "0.18.7"),
        .package(url: "https://github.com/argmaxinc/argmax-oss-swift.git",
                 revision: "e9c583783b1e1d4e01b283b426401392f0bac47e")
    ],
    targets: [
        .executableTarget(name: "LocalSpeech", dependencies: [
            "FluidAudio",
            .product(name: "WhisperKit", package: "argmax-oss-swift"),
            .product(name: "SpeakerKit", package: "argmax-oss-swift")
        ], swiftSettings: [.swiftLanguageMode(.v5)])
    ]
)
