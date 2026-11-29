#!/bin/sh
set -eu

source_root="$(git rev-parse --show-toplevel)"
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
cd "$temp"
git init -q --initial-branch=main
git config --local user.name 'Synthetic Test'
git config --local user.email 'synthetic@example.invalid'
git config --local commit.gpgsign false
git config --local core.hooksPath .githooks
cp -R "$source_root/.githooks" "$source_root/scripts" .
cp "$source_root/.gitignore" "$source_root/.gitleaks.toml" .
mkdir .tools
test -x "$source_root/.tools/gitleaks"
cp "$source_root/.tools/gitleaks" .tools/gitleaks

expect_block() {
  expected="$1"
  shift
  if "$@" > check-output.log 2>&1; then
    echo "Unexpected success: $expected" >&2
    exit 1
  fi
  grep -Fq "$expected" check-output.log
  if [ -n "${synthetic:-}" ] && grep -Fq "$synthetic" check-output.log; then
    echo 'Security output exposed the synthetic value.' >&2
    exit 1
  fi
  printf 'Blocked as expected: %s\n' "$expected"
}

for path in .env local.sqlite3 local.sqlite3-wal local.sqlite3-shm local.db-journal \
  'employee-records/dummy.csv' 'employee-identifiers/dummy.csv' \
  'railway-documents/register.png' 'original-documents/register.jpg' \
  'generated-pdfs/dummy.Pdf' 'printed-documents/dummy.docx' \
  '.tools/gitleaks' 'security-reports/results.json' 'dist/app.js' 'node_modules/pkg/index.js'
do
  git check-ignore -q -- "$path"
done
printf 'Exclusions passed (15 representative paths).\n'

file="$(printf 'normal file [test]\nwith newline.js')"
printf 'export const ready = true;\n' > "$file"
printf '# Placeholder-only example\n' > .env.example
git add -- "$file" .env.example
git commit -qm 'Clean synthetic fixture'
clean="$(git rev-parse HEAD)"
zero="$(printf '%040d' 0)"
printf 'refs/heads/main %s refs/heads/main %s\n' "$clean" "$zero" | .githooks/pre-push
printf 'Clean staged content, sanitized template, special filename, and initial push passed.\n'

printf '# Synthetic local settings\n' > .env
git add -f -- .env
expect_block 'prohibited path(s)' git commit -qm 'Prohibited fixture'
expect_block 'Tracked files:' node scripts/security/check.mjs check
git rm -q --cached -- .env

printf 'export const whitespace = true;  \n' > whitespace.js
git add -- whitespace.js
expect_block 'Git diff could not complete' git commit -qm 'Invalid patch formatting'
git rm -q --cached -- whitespace.js

mv .tools/gitleaks .tools/scanner
expect_block 'Gitleaks 8.30.1 is required' .githooks/pre-commit
printf 'refs/heads/main %s refs/heads/main %s\n' "$clean" "$zero" > updates
expect_block 'Gitleaks 8.30.1 is required' .githooks/pre-push < updates
mv .tools/scanner .tools/gitleaks

cp .gitleaks.toml .tools/original.toml
printf '[invalid\n' > .gitleaks.toml
expect_block 'Gitleaks could not complete' .githooks/pre-commit
mv .tools/original.toml .gitleaks.toml

synthetic="ghp_$(printf '%s' 'gP8zXm2sNa' 'Q4R1tY7uI3' 'oL5kJ9hG6f' 'D2cV8bN4mA')"
printf 'export const value = "%s";\n' "$synthetic" > staged.js
git add -- staged.js
printf 'export const value = "clean working tree";\n' > staged.js
expect_block 'Gitleaks detected a secret (details redacted)' git commit -qm 'Staged synthetic secret'

# Construct synthetic commits as input to pre-push without invoking a transport.
tree="$(git write-tree)"
unsafe="$(printf 'Synthetic outgoing fixture\n' | git commit-tree "$tree" -p "$clean")"
for remote in "$zero" "$clean"; do
  printf 'refs/heads/main %s refs/heads/main %s\n' "$unsafe" "$remote" > updates
  expect_block 'Gitleaks detected a secret (details redacted)' .githooks/pre-push < updates
done
git reset -q HEAD -- staged.js
git add -f -- .env
tree="$(git write-tree)"
unsafe="$(printf 'Synthetic prohibited path\n' | git commit-tree "$tree" -p "$clean")"
printf 'refs/heads/main %s refs/heads/main %s\n' "$unsafe" "$zero" > updates
expect_block 'prohibited path(s)' .githooks/pre-push < updates

test -z "$(git remote)"
printf 'All isolated security tests passed. Temporary fixtures are removed on exit.\n'
