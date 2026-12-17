#!/bin/sh
set -eu
bin=test/LocalSpeech/.build/release/LocalSpeech
out=.mobber/benchmark/trials
for model in "$@"; do
    case "$model" in
        nemotron) groups="es ts named" ;;
        small) groups="es ts named room headset design reply" ;;
        nano|cohere|ultra|glossary) groups="room headset design reply" ;;
        *) exit 2 ;;
    esac
    echo "Starting $model"
    if ! "$bin" "$model" $groups > "$out/$model.log" 2>&1; then
        head -25 "$out/$model.log"
        exit 1
    fi
    tail -4 "$out/$model.log"
done
