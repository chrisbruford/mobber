#!/bin/sh
set -eu
bin=test/LocalSpeech/.build/release/LocalSpeech
out=.mobber/benchmark/trials
for model in small nano ultra glossary cohere; do
    echo "Checking $model"
    groups="jargon"
    if [ "$model" = cohere ]; then groups="jargon es ts named"; fi
    if ! "$bin" "$model" $groups > "$out/confirm-$model.log" 2>&1; then
        tail -15 "$out/confirm-$model.log"
        exit 1
    fi
    tail -2 "$out/confirm-$model.log"
done
