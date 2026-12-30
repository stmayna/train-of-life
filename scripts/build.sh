#!/usr/bin/env bash
# Build: copy site/ into docs/ for GitHub Pages.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf docs
cp -r site docs
echo "docs/ rebuilt: $(du -sh docs | cut -f1)"
