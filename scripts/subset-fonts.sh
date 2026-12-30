#!/usr/bin/env bash
# Regenerates src/assets/fonts/*.woff2 from the @fontsource-variable packages.
# Needs fonttools and brotli: `uv pip install fonttools brotli` (or pip).
set -euo pipefail
cd "$(dirname "$0")/.."

CHARS=$(node -e '
const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(0x20 + i)).join("");
const latin = Array.from({ length: 64 }, (_, i) => String.fromCharCode(0xc0 + i)).join("");
const symbols = "\u00a0¥·×—–‘’“”…←→↗−⌘✕≈°€£";
process.stdout.write(ascii + latin + symbols);
')

for pkg in archivo instrument-sans jetbrains-mono; do
  python3 -m fontTools.subset \
    "node_modules/@fontsource-variable/$pkg/files/$pkg-latin-wght-normal.woff2" \
    --text="$CHARS" --flavor=woff2 --layout-features='*' \
    --output-file="src/assets/fonts/$pkg-latin-wght.woff2"
done
