#!/usr/bin/env bash
# Download the ONNX export of sentence-transformers/all-MiniLM-L6-v2 (Apache-2.0),
# the same Sentence-BERT model the v1 paper used, and check its hash.
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="${PKD_MODEL_DIR:-models}"
URL="https://chroma-onnx-models.s3.amazonaws.com/all-MiniLM-L6-v2/onnx.tar.gz"
SHA="4f148ba8ae9c2c7fbee4af2b132db8d06c6a6545b47fc83bbb98c3d22b8393e6"
mkdir -p "$DEST/all-MiniLM-L6-v2-onnx"
tmp="$(mktemp -d)"
curl -fsSL "$URL" -o "$tmp/onnx.tar.gz"
tar -xzf "$tmp/onnx.tar.gz" -C "$tmp"
cp "$tmp"/onnx/* "$DEST/all-MiniLM-L6-v2-onnx/"
rm -rf "$tmp"
echo "$SHA  $DEST/all-MiniLM-L6-v2-onnx/model.onnx" | sha256sum -c -
