#!/bin/sh
set -eu
cd "$(dirname "$0")"
worker=../../speech/Sources/MobberSpeech
# Run the app's real padding, silence handling and voice matching in isolation.
{
  sed -e '/^func run()/,$d' -e 's/^private func analyze/func analyze/' "$worker/main.swift"
  cat "$worker/Voices.swift"
} > Sources/LocalSpeech/Mobber.generated.swift
swift build -c release
