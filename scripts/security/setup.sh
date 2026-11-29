#!/bin/sh
set -eu

cd "$(git rev-parse --show-toplevel)"
version=8.30.1
case "$(uname -s):$(uname -m)" in
  Darwin:arm64) platform=darwin_arm64 ;;
  Darwin:x86_64) platform=darwin_x64 ;;
  *) echo 'This setup script supports macOS. See README.md.' >&2; exit 1 ;;
esac
asset="gitleaks_${version}_${platform}.tar.gz"
checksums="gitleaks_${version}_checksums.txt"
base="https://github.com/gitleaks/gitleaks/releases/download/v$version"
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
curl -fsSL "$base/$asset" -o "$temp/$asset"
curl -fsSL "$base/$checksums" -o "$temp/$checksums"
(
  cd "$temp"
  awk -v name="$asset" '$2 == name { print; hits++ } END { if (hits != 1) exit 1 }' "$checksums" > asset.sha256
  shasum -a 256 -c asset.sha256
  tar -xzf "$asset" gitleaks
  test "$(./gitleaks version)" = "$version"
)
mkdir -p .tools
install -m 755 "$temp/gitleaks" .tools/gitleaks
git config --local core.hooksPath .githooks
.tools/gitleaks version
