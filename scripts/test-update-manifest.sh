#!/usr/bin/env bash
set -euo pipefail
umask 077
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
mkdir "$fixture/nsis"
version=$(node -p "require('./apps/desktop/src-tauri/tauri.conf.json').version")
installer="$fixture/nsis/Healthly_${version}_x64-setup.exe"
printf 'fixture' > "$installer"
export HEALTHLY_UPDATE_MANIFEST=https://updates.example.org/desktop/latest.json
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=fixture-only
npm run tauri -- signer generate --ci -p fixture-only -w "$fixture/key" >/dev/null
npm run tauri -- signer sign -f "$fixture/key" --app-version "$version" "$installer" >/dev/null
node scripts/update-manifest.mjs "$fixture"
node -e "const doc=require(process.argv[1]);console.log(doc.version,doc.platforms['windows-x86_64'].url)" "$fixture/latest.json"
npm run tauri -- signer sign -f "$fixture/key" --app-version 0.0.1 "$installer" >/dev/null
if node scripts/update-manifest.mjs "$fixture" 2>/dev/null; then exit 1; fi
echo 'Versão divergente recusada.'
