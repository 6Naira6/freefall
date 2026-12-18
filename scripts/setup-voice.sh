#!/bin/bash
# One-time setup for free, offline voice input (whisper.cpp + the ~150 MB English base model).
set -e
command -v ffmpeg >/dev/null || brew install ffmpeg
command -v whisper-cli >/dev/null || brew install whisper-cpp
mkdir -p "$HOME/.freefall"
MODEL="$HOME/.freefall/ggml-base.en.bin"
if [ ! -f "$MODEL" ]; then
  echo "Downloading whisper base.en model (~150 MB) from Hugging Face…"
  curl -L --fail -o "$MODEL" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
fi
echo "Voice is ready."
